import { eq } from "drizzle-orm";
import { google } from "googleapis";
import { GOOGLE_SHEETS_SCOPE } from "@facebook-publisher/shared";
import type { AppConfig } from "../../config/env.js";
import type { AppDatabase } from "../../database/client.js";
import { appSettings, oauthTokens } from "../../database/schema/index.js";
import type { SecretStore } from "../../security/secret-store.js";
import { createPkcePair, randomUrlSafe } from "../../security/pkce.js";
import { AppError } from "../../utils/api-error.js";
import { utcNow } from "../../utils/time.js";

const PROVIDER = "google";
const PENDING_PREFIX = "oauth:google:pending:";
const TOKEN_REF_PREFIX = "google-oauth:";

export type GoogleTokenPayload = {
  access_token: string;
  refresh_token?: string;
  expiry_date?: number;
  token_type?: string;
  scope?: string;
};

export type GoogleOAuthService = {
  isConfigured(): boolean;
  startAuthorization(): Promise<{ authorizationUrl: string }>;
  handleCallback(query: { code?: string; state?: string; error?: string }): Promise<void>;
  getAccessToken(): Promise<string>;
  getStatus(): Promise<{
    connected: boolean;
    accountId: string | null;
    expiresAt: string | null;
  }>;
  disconnect(): Promise<void>;
};

type PendingOAuth = {
  codeVerifier: string;
  expiresAt: string;
};

export type GoogleOAuthAdapters = {
  exchangeCode?: (input: {
    code: string;
    codeVerifier: string;
  }) => Promise<GoogleTokenPayload>;
  lookupAccountId?: (accessToken: string) => Promise<string | null>;
};

export function createGoogleOAuthService(
  config: AppConfig,
  db: AppDatabase,
  secretStore: SecretStore,
  adapters: GoogleOAuthAdapters = {},
): GoogleOAuthService {
  function requireConfigured(): { clientId: string; clientSecret: string | undefined } {
    if (!config.GOOGLE_CLIENT_ID) {
      throw new AppError(
        "GOOGLE_OAUTH_NOT_CONFIGURED",
        "Google OAuth is not configured. Set GOOGLE_CLIENT_ID (see docs/google-setup.md).",
        503,
      );
    }
    return {
      clientId: config.GOOGLE_CLIENT_ID,
      clientSecret: config.GOOGLE_CLIENT_SECRET,
    };
  }

  function client() {
    const creds = requireConfigured();
    return new google.auth.OAuth2(
      creds.clientId,
      creds.clientSecret,
      config.googleRedirectUri,
    );
  }

  return {
    isConfigured() {
      return Boolean(config.GOOGLE_CLIENT_ID);
    },

    async startAuthorization() {
      const oauth2 = client();
      const state = randomUrlSafe(24);
      const pkce = createPkcePair();
      const pending: PendingOAuth = {
        codeVerifier: pkce.verifier,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      };
      await db
        .insert(appSettings)
        .values({
          key: `${PENDING_PREFIX}${state}`,
          value: JSON.stringify(pending),
          updatedAt: utcNow(),
        })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: JSON.stringify(pending), updatedAt: utcNow() },
        });

      const authorizationUrl = oauth2.generateAuthUrl({
        access_type: "offline",
        prompt: "consent",
        scope: [GOOGLE_SHEETS_SCOPE],
        state,
        code_challenge: pkce.challenge,
        code_challenge_method: "S256" as never,
      });
      return { authorizationUrl };
    },

    async handleCallback(query) {
      if (query.error) {
        throw new AppError(
          "GOOGLE_OAUTH_DENIED",
          "Google authorization was cancelled or denied.",
          400,
          { googleError: query.error },
        );
      }
      const { code, state } = query;
      if (!code || !state) {
        throw new AppError(
          "GOOGLE_OAUTH_STATE_INVALID",
          "The OAuth callback is missing code or state.",
          400,
        );
      }

      const key = `${PENDING_PREFIX}${state}`;
      const rows = await db.select().from(appSettings).where(eq(appSettings.key, key));
      const pendingRow = rows[0];
      await db.delete(appSettings).where(eq(appSettings.key, key));

      if (!pendingRow) {
        throw new AppError(
          "GOOGLE_OAUTH_STATE_INVALID",
          "The OAuth state is invalid or has already been used.",
          400,
        );
      }

      let pending: PendingOAuth;
      try {
        pending = JSON.parse(pendingRow.value) as PendingOAuth;
      } catch {
        throw new AppError("GOOGLE_OAUTH_STATE_INVALID", "The OAuth state is invalid.", 400);
      }

      if (new Date(pending.expiresAt).getTime() < Date.now()) {
        throw new AppError("GOOGLE_OAUTH_STATE_INVALID", "The OAuth state has expired.", 400);
      }

      let tokens: GoogleTokenPayload;
      if (adapters.exchangeCode) {
        tokens = await adapters.exchangeCode({
          code,
          codeVerifier: pending.codeVerifier,
        });
      } else {
        const oauth2 = client();
        const res = await oauth2.getToken({
          code,
          codeVerifier: pending.codeVerifier,
        });
        tokens = {
          access_token: res.tokens.access_token ?? "",
          refresh_token: res.tokens.refresh_token ?? undefined,
          expiry_date: res.tokens.expiry_date ?? undefined,
          token_type: res.tokens.token_type ?? undefined,
          scope: res.tokens.scope ?? undefined,
        };
      }

      if (!tokens.access_token) {
        throw new AppError("GOOGLE_OAUTH_FAILED", "Google did not return an access token.", 502);
      }

      let accountId = "default";
      if (adapters.lookupAccountId) {
        accountId = (await adapters.lookupAccountId(tokens.access_token)) ?? "default";
      } else {
        try {
          const oauth2 = client();
          oauth2.setCredentials({ access_token: tokens.access_token });
          const oauth2Api = google.oauth2({ version: "v2", auth: oauth2 });
          const info = await oauth2Api.tokeninfo({ access_token: tokens.access_token });
          if (info.data.user_id) {
            accountId = info.data.user_id;
          }
        } catch {
          accountId = "default";
        }
      }

      const tokenRef = `${TOKEN_REF_PREFIX}${accountId}`;
      const payload: GoogleTokenPayload = {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token ?? undefined,
        expiry_date: tokens.expiry_date ?? undefined,
        token_type: tokens.token_type ?? undefined,
        scope: tokens.scope ?? GOOGLE_SHEETS_SCOPE,
      };

      const existing = await db
        .select()
        .from(oauthTokens)
        .where(eq(oauthTokens.provider, PROVIDER));
      const previous = existing[0];
      if (previous && previous.tokenRef !== tokenRef) {
        await secretStore.deleteSecret(previous.tokenRef);
      }

      if (previous && !payload.refresh_token) {
        const previousSecret = await secretStore.getSecret(previous.tokenRef);
        if (previousSecret) {
          try {
            const old = JSON.parse(previousSecret) as GoogleTokenPayload;
            if (old.refresh_token) {
              payload.refresh_token = old.refresh_token;
            }
          } catch {
            /* ignore */
          }
        }
      }

      await secretStore.setSecret(tokenRef, JSON.stringify(payload));
      const expiresAt =
        payload.expiry_date !== undefined
          ? new Date(payload.expiry_date).toISOString()
          : null;
      const now = utcNow();

      if (previous) {
        await db
          .update(oauthTokens)
          .set({
            accountId,
            tokenRef,
            expiresAt,
            scopes: GOOGLE_SHEETS_SCOPE,
            updatedAt: now,
          })
          .where(eq(oauthTokens.id, previous.id));
      } else {
        await db.insert(oauthTokens).values({
          provider: PROVIDER,
          accountId,
          tokenRef,
          expiresAt,
          scopes: GOOGLE_SHEETS_SCOPE,
          createdAt: now,
          updatedAt: now,
        });
      }
    },

    async getAccessToken() {
      const rows = await db.select().from(oauthTokens).where(eq(oauthTokens.provider, PROVIDER));
      const record = rows[0];
      if (!record) {
        throw new AppError(
          "GOOGLE_NOT_CONNECTED",
          "Connect a Google account before using Sheets.",
          401,
        );
      }
      const raw = await secretStore.getSecret(record.tokenRef);
      if (!raw) {
        throw new AppError(
          "GOOGLE_NOT_CONNECTED",
          "Google token is missing from the secret store. Reconnect the account.",
          401,
        );
      }

      let payload: GoogleTokenPayload;
      try {
        payload = JSON.parse(raw) as GoogleTokenPayload;
      } catch {
        throw new AppError("GOOGLE_NOT_CONNECTED", "Google token storage is corrupt.", 401);
      }

      const oauth2 = client();
      oauth2.setCredentials({
        access_token: payload.access_token,
        refresh_token: payload.refresh_token,
        expiry_date: payload.expiry_date,
      });

      const tokenResponse = await oauth2.getAccessToken();
      const accessToken = tokenResponse.token;
      if (!accessToken) {
        throw new AppError(
          "GOOGLE_NOT_CONNECTED",
          "Could not refresh the Google access token. Reconnect the account.",
          401,
        );
      }

      const credentials = oauth2.credentials;
      const next: GoogleTokenPayload = {
        access_token: credentials.access_token ?? accessToken,
        refresh_token: credentials.refresh_token ?? payload.refresh_token,
        expiry_date: credentials.expiry_date ?? payload.expiry_date,
        token_type: credentials.token_type ?? payload.token_type,
        scope: credentials.scope ?? payload.scope,
      };
      await secretStore.setSecret(record.tokenRef, JSON.stringify(next));
      if (next.expiry_date) {
        await db
          .update(oauthTokens)
          .set({
            expiresAt: new Date(next.expiry_date).toISOString(),
            updatedAt: utcNow(),
          })
          .where(eq(oauthTokens.id, record.id));
      }
      return accessToken;
    },

    async getStatus() {
      const rows = await db.select().from(oauthTokens).where(eq(oauthTokens.provider, PROVIDER));
      const record = rows[0];
      if (!record) {
        return { connected: false, accountId: null, expiresAt: null };
      }
      const secret = await secretStore.getSecret(record.tokenRef);
      return {
        connected: Boolean(secret),
        accountId: record.accountId,
        expiresAt: record.expiresAt,
      };
    },

    async disconnect() {
      const rows = await db.select().from(oauthTokens).where(eq(oauthTokens.provider, PROVIDER));
      const record = rows[0];
      if (record) {
        await secretStore.deleteSecret(record.tokenRef);
        await db.delete(oauthTokens).where(eq(oauthTokens.id, record.id));
      }
    },
  };
}