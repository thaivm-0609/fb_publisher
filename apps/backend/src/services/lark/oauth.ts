import { eq } from "drizzle-orm";
import { LARK_OAUTH_SCOPES } from "@facebook-publisher/shared";
import type { AppConfig } from "../../config/env.js";
import type { AppDatabase } from "../../database/client.js";
import { appSettings, oauthTokens } from "../../database/schema/index.js";
import type { SecretStore } from "../../security/secret-store.js";
import { randomUrlSafe } from "../../security/pkce.js";
import { AppError } from "../../utils/api-error.js";
import { utcNow } from "../../utils/time.js";

const PROVIDER = "lark";
const PENDING_PREFIX = "oauth:lark:pending:";
const TOKEN_REF_PREFIX = "lark-oauth:";

export type LarkTokenPayload = {
  access_token: string;
  refresh_token?: string;
  expiry_date?: number;
  token_type?: string;
  scope?: string;
};

export type LarkOAuthService = {
  isConfigured(): boolean;
  startAuthorization(): Promise<{ authorizationUrl: string }>;
  handleCallback(query: { code?: string; state?: string; error?: string }): Promise<void>;
  getAccessToken(): Promise<string>;
  getStatus(): Promise<{
    connected: boolean;
    accountId: string | null;
    expiresAt: string | null;
  }>;
  getProfile(): Promise<{
    openId: string;
    name: string | null;
    email: string | null;
  } | null>;
  disconnect(): Promise<void>;
};

type PendingOAuth = {
  expiresAt: string;
};

export type LarkOAuthAdapters = {
  exchangeCode?: (input: { code: string }) => Promise<LarkTokenPayload>;
  refreshToken?: (refreshToken: string) => Promise<LarkTokenPayload>;
  lookupAccountId?: (accessToken: string) => Promise<string | null>;
};

function larkNumericCode(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function larkErrorDetail(json: Record<string, unknown>): string {
  if (typeof json.error_description === "string" && json.error_description.trim()) {
    return json.error_description.trim();
  }
  if (typeof json.msg === "string" && json.msg.trim()) {
    return json.msg.trim();
  }
  if (typeof json.error === "string" && json.error.trim()) {
    return json.error.trim();
  }
  return "Lark OAuth failed.";
}

function unwrapToken(json: Record<string, unknown>): LarkTokenPayload {
  const nested =
    json.data && typeof json.data === "object" ? (json.data as Record<string, unknown>) : json;
  const access = nested.access_token;
  if (typeof access !== "string" || !access) {
    throw new AppError("LARK_OAUTH_FAILED", `Lark OAuth failed: ${larkErrorDetail(json)}`, 502);
  }
  const expiresIn = nested.expires_in;
  const expiryDate =
    typeof expiresIn === "number" ? Date.now() + expiresIn * 1000 : undefined;
  return {
    access_token: access,
    refresh_token: typeof nested.refresh_token === "string" ? nested.refresh_token : undefined,
    expiry_date: expiryDate,
    token_type: typeof nested.token_type === "string" ? nested.token_type : "Bearer",
    scope: typeof nested.scope === "string" ? nested.scope : LARK_OAUTH_SCOPES,
  };
}

export function createLarkOAuthService(
  config: AppConfig,
  db: AppDatabase,
  secretStore: SecretStore,
  adapters: LarkOAuthAdapters = {},
): LarkOAuthService {
  const openApiBase = config.LARK_OPEN_API_BASE.replace(/\/$/, "");
  const accountsBase = config.LARK_ACCOUNTS_BASE.replace(/\/$/, "");

  function requireConfigured(): { appId: string; appSecret: string } {
    if (!config.LARK_APP_ID || !config.LARK_APP_SECRET) {
      throw new AppError(
        "LARK_OAUTH_NOT_CONFIGURED",
        "Lark OAuth is not configured. Set LARK_APP_ID and LARK_APP_SECRET (see docs/lark-setup.md).",
        503,
      );
    }
    return { appId: config.LARK_APP_ID, appSecret: config.LARK_APP_SECRET };
  }

  async function tokenRequest(body: Record<string, string>): Promise<LarkTokenPayload> {
    const creds = requireConfigured();
    const response = await fetch(`${openApiBase}/open-apis/authen/v2/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        client_id: creds.appId,
        client_secret: creds.appSecret,
        ...body,
      }),
    });
    const json = (await response.json()) as Record<string, unknown>;
    const larkCode = larkNumericCode(json.code);
    if (larkCode !== null && larkCode !== 0) {
      throw new AppError(
        "LARK_OAUTH_FAILED",
        `Lark OAuth failed: ${larkErrorDetail(json)}`,
        502,
        { larkCode },
      );
    }
    if (!response.ok) {
      throw new AppError(
        "LARK_OAUTH_FAILED",
        `Lark OAuth failed: ${larkErrorDetail(json)}`,
        502,
      );
    }
    return unwrapToken(json);
  }

  async function lookupOpenId(accessToken: string): Promise<string | null> {
    if (adapters.lookupAccountId) {
      return adapters.lookupAccountId(accessToken);
    }
    try {
      const response = await fetch(`${openApiBase}/open-apis/authen/v1/user_info`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const json = (await response.json()) as {
        code?: number;
        data?: { open_id?: string };
      };
      if (json.code === 0 && json.data?.open_id) {
        return json.data.open_id;
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  const service: LarkOAuthService = {
    isConfigured() {
      return Boolean(config.LARK_APP_ID && config.LARK_APP_SECRET);
    },

    async startAuthorization() {
      const { appId } = requireConfigured();
      const state = randomUrlSafe(24);
      const pending: PendingOAuth = {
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

      const authorizationUrl = new URL(`${accountsBase}/open-apis/authen/v1/authorize`);
      authorizationUrl.searchParams.set("client_id", appId);
      authorizationUrl.searchParams.set("redirect_uri", config.larkRedirectUri);
      authorizationUrl.searchParams.set("response_type", "code");
      authorizationUrl.searchParams.set("state", state);
      authorizationUrl.searchParams.set("scope", LARK_OAUTH_SCOPES);
      return { authorizationUrl: authorizationUrl.toString() };
    },

    async handleCallback(query) {
      if (query.error) {
        throw new AppError(
          "LARK_OAUTH_DENIED",
          "Lark authorization was cancelled or denied.",
          400,
          { larkError: query.error },
        );
      }
      const { code, state } = query;
      if (!code || !state) {
        throw new AppError(
          "LARK_OAUTH_STATE_INVALID",
          "The OAuth callback is missing code or state.",
          400,
        );
      }

      const key = `${PENDING_PREFIX}${state}`;
      const rows = await db.select().from(appSettings).where(eq(appSettings.key, key));
      const pendingRow = rows[0];

      if (!pendingRow) {
        throw new AppError(
          "LARK_OAUTH_STATE_INVALID",
          "The OAuth state is invalid or has already been used.",
          400,
        );
      }

      let pending: PendingOAuth;
      try {
        pending = JSON.parse(pendingRow.value) as PendingOAuth;
      } catch {
        throw new AppError("LARK_OAUTH_STATE_INVALID", "The OAuth state is invalid.", 400);
      }

      if (new Date(pending.expiresAt).getTime() < Date.now()) {
        await db.delete(appSettings).where(eq(appSettings.key, key));
        throw new AppError("LARK_OAUTH_STATE_INVALID", "The OAuth state has expired.", 400);
      }

      const tokens = adapters.exchangeCode
        ? await adapters.exchangeCode({ code })
        : await tokenRequest({
            grant_type: "authorization_code",
            code,
            redirect_uri: config.larkRedirectUri,
          });
      await db.delete(appSettings).where(eq(appSettings.key, key));

      const accountId = (await lookupOpenId(tokens.access_token)) ?? "default";
      const tokenRef = `${TOKEN_REF_PREFIX}${accountId}`;
      const payload: LarkTokenPayload = {
        ...tokens,
        scope: tokens.scope ?? LARK_OAUTH_SCOPES,
      };

      const existing = await db.select().from(oauthTokens).where(eq(oauthTokens.provider, PROVIDER));
      const previous = existing[0];
      if (previous && previous.tokenRef !== tokenRef) {
        await secretStore.deleteSecret(previous.tokenRef);
      }

      if (previous && !payload.refresh_token) {
        const previousSecret = await secretStore.getSecret(previous.tokenRef);
        if (previousSecret) {
          try {
            const old = JSON.parse(previousSecret) as LarkTokenPayload;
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
        payload.expiry_date !== undefined ? new Date(payload.expiry_date).toISOString() : null;
      const now = utcNow();

      if (previous) {
        await db
          .update(oauthTokens)
          .set({
            accountId,
            tokenRef,
            expiresAt,
            scopes: LARK_OAUTH_SCOPES,
            updatedAt: now,
          })
          .where(eq(oauthTokens.id, previous.id));
      } else {
        await db.insert(oauthTokens).values({
          provider: PROVIDER,
          accountId,
          tokenRef,
          expiresAt,
          scopes: LARK_OAUTH_SCOPES,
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
          "LARK_NOT_CONNECTED",
          "Connect a Lark account before using Sheets.",
          401,
        );
      }
      const raw = await secretStore.getSecret(record.tokenRef);
      if (!raw) {
        throw new AppError(
          "LARK_NOT_CONNECTED",
          "Lark token is missing from the secret store. Reconnect the account.",
          401,
        );
      }

      let payload: LarkTokenPayload;
      try {
        payload = JSON.parse(raw) as LarkTokenPayload;
      } catch {
        throw new AppError("LARK_NOT_CONNECTED", "Lark token storage is corrupt.", 401);
      }

      const stillValid =
        payload.expiry_date !== undefined && payload.expiry_date > Date.now() + 60_000;
      if (stillValid) {
        return payload.access_token;
      }

      if (!payload.refresh_token) {
        throw new AppError(
          "LARK_NOT_CONNECTED",
          "Could not refresh the Lark access token. Reconnect the account.",
          401,
        );
      }

      const next = adapters.refreshToken
        ? await adapters.refreshToken(payload.refresh_token)
        : await tokenRequest({
            grant_type: "refresh_token",
            refresh_token: payload.refresh_token,
          });
      const merged: LarkTokenPayload = {
        access_token: next.access_token,
        refresh_token: next.refresh_token ?? payload.refresh_token,
        expiry_date: next.expiry_date ?? payload.expiry_date,
        token_type: next.token_type ?? payload.token_type,
        scope: next.scope ?? payload.scope,
      };
      await secretStore.setSecret(record.tokenRef, JSON.stringify(merged));
      if (merged.expiry_date) {
        await db
          .update(oauthTokens)
          .set({
            expiresAt: new Date(merged.expiry_date).toISOString(),
            updatedAt: utcNow(),
          })
          .where(eq(oauthTokens.id, record.id));
      }
      return merged.access_token;
    },

    async getProfile() {
      const rows = await db.select().from(oauthTokens).where(eq(oauthTokens.provider, PROVIDER));
      const record = rows[0];
      if (!record) {
        return null;
      }
      let accessToken: string;
      try {
        accessToken = await service.getAccessToken();
      } catch {
        return null;
      }
      if (adapters.lookupAccountId) {
        const openId = (await adapters.lookupAccountId(accessToken)) ?? record.accountId ?? "";
        return { openId, name: null, email: null };
      }
      try {
        const response = await fetch(`${openApiBase}/open-apis/authen/v1/user_info`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const json = (await response.json()) as {
          code?: number;
          data?: { open_id?: string; name?: string; en_name?: string; email?: string };
        };
        if (json.code !== 0 || !json.data?.open_id) {
          return {
            openId: record.accountId ?? "",
            name: null,
            email: null,
          };
        }
        return {
          openId: json.data.open_id,
          name: json.data.name ?? json.data.en_name ?? null,
          email: json.data.email ?? null,
        };
      } catch {
        return {
          openId: record.accountId ?? "",
          name: null,
          email: null,
        };
      }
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
  return service;
}
