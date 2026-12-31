import { eq } from "drizzle-orm";
import { META_OAUTH_SCOPES } from "@facebook-publisher/shared";
import type { AppConfig } from "../../config/env.js";
import type { AppDatabase } from "../../database/client.js";
import { appSettings, oauthTokens, pages } from "../../database/schema/index.js";
import type { SecretStore } from "../../security/secret-store.js";
import { randomUrlSafe } from "../../security/pkce.js";
import { AppError } from "../../utils/api-error.js";
import { utcNow } from "../../utils/time.js";
import type { MetaGraphClient, MetaPageSummary } from "./client.js";

const PROVIDER = "meta";
const PENDING_PREFIX = "oauth:meta:pending:";
const USER_TOKEN_REF_PREFIX = "meta-user:";
const PAGE_TOKEN_REF_PREFIX = "meta-page:";

type PendingOAuth = {
  expiresAt: string;
};

export type MetaAuthService = {
  isConfigured(): boolean;
  startAuthorization(): Promise<{ authorizationUrl: string }>;
  handleCallback(query: { code?: string; state?: string; error?: string }): Promise<void>;
  getStatus(): Promise<{
    connected: boolean;
    accountId: string | null;
    expiresAt: string | null;
    scopes: string[];
    graphApiVersion: string;
  }>;
  listAccessiblePages(): Promise<Array<{ facebookPageId: string; pageName: string; tasks: string[] }>>;
  selectPage(facebookPageId: string): Promise<{
    id: number;
    facebookPageId: string;
    pageName: string;
    isActive: boolean;
    tokenExpiresAt: string | null;
  }>;
  getSelectedPage(): Promise<{
    id: number;
    facebookPageId: string;
    pageName: string;
    isActive: boolean;
    tokenExpiresAt: string | null;
    tokenRef: string;
  } | null>;
  pageForPublish(pageName: string): Promise<{
    id: number;
    facebookPageId: string;
    pageName: string;
    tokenRef: string;
  }>;
  getPageAccessToken(tokenRef: string): Promise<string>;
  disconnect(): Promise<void>;
};

type UserTokenPayload = {
  access_token: string;
  expires_at: string | null;
};

type PageTokenPayload = {
  access_token: string;
};

export function createMetaAuthService(
  config: AppConfig,
  db: AppDatabase,
  secretStore: SecretStore,
  graph: MetaGraphClient,
): MetaAuthService {
  function requireConfigured(): { appId: string; appSecret: string } {
    if (!config.META_APP_ID || !config.META_APP_SECRET) {
      throw new AppError(
        "META_OAUTH_NOT_CONFIGURED",
        "Meta OAuth is not configured. Set META_APP_ID and META_APP_SECRET (see docs/meta-setup.md).",
        503,
      );
    }
    return { appId: config.META_APP_ID, appSecret: config.META_APP_SECRET };
  }

  async function getUserTokenRecord() {
    const rows = await db.select().from(oauthTokens).where(eq(oauthTokens.provider, PROVIDER));
    return rows[0] ?? null;
  }

  async function getUserAccessToken(): Promise<string> {
    const record = await getUserTokenRecord();
    if (!record) {
      throw new AppError("META_NOT_CONNECTED", "Connect a Facebook account first.", 401);
    }
    const raw = await secretStore.getSecret(record.tokenRef);
    if (!raw) {
      throw new AppError(
        "META_NOT_CONNECTED",
        "The Facebook token is missing from the secret store. Reconnect the account.",
        401,
      );
    }
    const payload = JSON.parse(raw) as UserTokenPayload;
    if (!payload.access_token) {
      throw new AppError("META_NOT_CONNECTED", "Facebook token storage is corrupt.", 401);
    }
    return payload.access_token;
  }

  return {
    isConfigured() {
      return Boolean(config.META_APP_ID && config.META_APP_SECRET);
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

      const url = new URL(`https://www.facebook.com/${config.META_GRAPH_API_VERSION}/dialog/oauth`);
      url.searchParams.set("client_id", appId);
      url.searchParams.set("redirect_uri", config.metaRedirectUri);
      url.searchParams.set("state", state);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", META_OAUTH_SCOPES.join(","));
      return { authorizationUrl: url.toString() };
    },

    async handleCallback(query) {
      requireConfigured();
      if (query.error) {
        throw new AppError(
          "META_OAUTH_DENIED",
          "Facebook authorization was cancelled or denied.",
          400,
          { metaError: query.error },
        );
      }
      const { code, state } = query;
      if (!code || !state) {
        throw new AppError(
          "META_OAUTH_STATE_INVALID",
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
          "META_OAUTH_STATE_INVALID",
          "The OAuth state is invalid or has already been used.",
          400,
        );
      }
      const pending = JSON.parse(pendingRow.value) as PendingOAuth;
      if (new Date(pending.expiresAt).getTime() < Date.now()) {
        throw new AppError("META_OAUTH_STATE_INVALID", "The OAuth state has expired.", 400);
      }

      const shortLived = await graph.exchangeCode(code, config.metaRedirectUri);
      const longLived = await graph.exchangeLongLivedUserToken(shortLived.accessToken);
      const accountId = await graph.getUserId(longLived.accessToken);
      const tokenRef = `${USER_TOKEN_REF_PREFIX}${accountId}`;
      const expiresAt =
        longLived.expiresIn !== null
          ? new Date(Date.now() + longLived.expiresIn * 1000).toISOString()
          : null;
      const payload: UserTokenPayload = {
        access_token: longLived.accessToken,
        expires_at: expiresAt,
      };
      await secretStore.setSecret(tokenRef, JSON.stringify(payload));

      const existing = await getUserTokenRecord();
      const now = utcNow();
      const scopes = META_OAUTH_SCOPES.join(",");
      if (existing) {
        if (existing.tokenRef !== tokenRef) {
          await secretStore.deleteSecret(existing.tokenRef);
        }
        await db
          .update(oauthTokens)
          .set({
            accountId,
            tokenRef,
            expiresAt,
            scopes,
            updatedAt: now,
          })
          .where(eq(oauthTokens.id, existing.id));
      } else {
        await db.insert(oauthTokens).values({
          provider: PROVIDER,
          accountId,
          tokenRef,
          expiresAt,
          scopes,
          createdAt: now,
          updatedAt: now,
        });
      }
    },

    async getStatus() {
      const record = await getUserTokenRecord();
      if (!record) {
        return {
          connected: false,
          accountId: null,
          expiresAt: null,
          scopes: [],
          graphApiVersion: config.META_GRAPH_API_VERSION,
        };
      }
      const secret = await secretStore.getSecret(record.tokenRef);
      return {
        connected: Boolean(secret),
        accountId: record.accountId,
        expiresAt: record.expiresAt,
        scopes: record.scopes ? record.scopes.split(",") : [],
        graphApiVersion: config.META_GRAPH_API_VERSION,
      };
    },

    async listAccessiblePages() {
      const token = await getUserAccessToken();
      const listed = await graph.listPages(token);
      return listed.map((p) => ({
        facebookPageId: p.id,
        pageName: p.name,
        tasks: p.tasks,
      }));
    },

    async selectPage(facebookPageId: string) {
      const token = await getUserAccessToken();
      const listed = await graph.listPages(token);
      const match: MetaPageSummary | undefined = listed.find((p) => p.id === facebookPageId);
      if (!match) {
        throw new AppError(
          "PAGE_NOT_ACCESSIBLE",
          "That Page is not in the connected Facebook account's accessible Pages.",
          400,
        );
      }

      const tokenRef = `${PAGE_TOKEN_REF_PREFIX}${match.id}`;
      const pagePayload: PageTokenPayload = { access_token: match.accessToken };
      await secretStore.setSecret(tokenRef, JSON.stringify(pagePayload));

      const now = utcNow();
      await db.update(pages).set({ isActive: false, updatedAt: now });

      const existing = await db
        .select()
        .from(pages)
        .where(eq(pages.facebookPageId, match.id));
      const current = existing[0];
      if (current) {
        await db
          .update(pages)
          .set({
            pageName: match.name,
            tokenRef,
            isActive: true,
            updatedAt: now,
          })
          .where(eq(pages.id, current.id));
        return {
          id: current.id,
          facebookPageId: match.id,
          pageName: match.name,
          isActive: true,
          tokenExpiresAt: current.tokenExpiresAt,
        };
      }

      const inserted = await db
        .insert(pages)
        .values({
          facebookPageId: match.id,
          pageName: match.name,
          tokenRef,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: pages.id });
      const id = inserted[0]?.id;
      if (id === undefined) {
        throw new AppError("INTERNAL_ERROR", "Failed to store the selected Page.", 500);
      }
      return {
        id,
        facebookPageId: match.id,
        pageName: match.name,
        isActive: true,
        tokenExpiresAt: null,
      };
    },

    async pageForPublish(pageName: string) {
      const wanted = pageName.trim().toLowerCase();
      const token = await getUserAccessToken();
      const listed = await graph.listPages(token);
      const match = listed.find((page) => page.name.trim().toLowerCase() === wanted);
      if (!match) {
        throw new AppError(
          "PAGE_NOT_ACCESSIBLE",
          `Page '${pageName}' is not in the connected Facebook account's accessible Pages.`,
          400,
        );
      }
      const tokenRef = `${PAGE_TOKEN_REF_PREFIX}${match.id}`;
      await secretStore.setSecret(tokenRef, JSON.stringify({ access_token: match.accessToken }));
      const now = utcNow();
      const existing = await db
        .select()
        .from(pages)
        .where(eq(pages.facebookPageId, match.id));
      const current = existing[0];
      if (current) {
        await db
          .update(pages)
          .set({
            pageName: match.name,
            tokenRef,
            updatedAt: now,
          })
          .where(eq(pages.id, current.id));
        return {
          id: current.id,
          facebookPageId: match.id,
          pageName: match.name,
          tokenRef,
        };
      }
      const inserted = await db
        .insert(pages)
        .values({
          facebookPageId: match.id,
          pageName: match.name,
          tokenRef,
          isActive: false,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: pages.id });
      const id = inserted[0]?.id;
      if (id === undefined) {
        throw new AppError("INTERNAL_ERROR", "Failed to store the Page token.", 500);
      }
      return {
        id,
        facebookPageId: match.id,
        pageName: match.name,
        tokenRef,
      };
    },

    async getSelectedPage() {
      const rows = await db.select().from(pages).where(eq(pages.isActive, true));
      const page = rows[0];
      if (!page) {
        return null;
      }
      return {
        id: page.id,
        facebookPageId: page.facebookPageId,
        pageName: page.pageName,
        isActive: page.isActive,
        tokenExpiresAt: page.tokenExpiresAt,
        tokenRef: page.tokenRef,
      };
    },

    async getPageAccessToken(tokenRef: string) {
      const raw = await secretStore.getSecret(tokenRef);
      if (!raw) {
        throw new AppError(
          "META_NOT_CONNECTED",
          "The Page token is missing. Select the Page again.",
          401,
        );
      }
      const payload = JSON.parse(raw) as PageTokenPayload;
      if (!payload.access_token) {
        throw new AppError("META_NOT_CONNECTED", "Page token storage is corrupt.", 401);
      }
      return payload.access_token;
    },

    async disconnect() {
      const pageRows = await db.select().from(pages);
      for (const page of pageRows) {
        await secretStore.deleteSecret(page.tokenRef);
      }
      await db.update(pages).set({ isActive: false, updatedAt: utcNow() });
      const record = await getUserTokenRecord();
      if (record) {
        await secretStore.deleteSecret(record.tokenRef);
        await db.delete(oauthTokens).where(eq(oauthTokens.id, record.id));
      }
    },
  };
}