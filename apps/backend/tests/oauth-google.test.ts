import { afterEach, describe, expect, it } from "vitest";
import { appSettings } from "../src/database/schema/index.js";
import { createTestApp, removeDirs, tempDataDir } from "./helpers.js";

const tempDirs: string[] = [];

afterEach(() => {
  removeDirs(tempDirs);
});

describe("Google OAuth", () => {
  it("rejects start when client id is missing", async () => {
    const dataDir = tempDataDir(tempDirs);
    const { app, sqlite } = await createTestApp({
      dataDir,
      omitGoogleClient: true,
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/auth/google/start",
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("GOOGLE_OAUTH_NOT_CONFIGURED");

    await app.close();
    sqlite.close();
  });

  it("returns an authorization URL and stores one-time state", async () => {
    const dataDir = tempDataDir(tempDirs);
    const { app, sqlite, db } = await createTestApp({ dataDir });

    const response = await app.inject({
      method: "POST",
      url: "/api/auth/google/start",
    });
    expect(response.statusCode).toBe(200);
    const url = new URL(response.json().authorizationUrl);
    expect(url.hostname).toBe("accounts.google.com");
    const state = url.searchParams.get("state");
    expect(state).toBeTruthy();
    const pending = await db.select().from(appSettings);
    expect(pending.some((r) => r.key.includes(state ?? ""))).toBe(true);

    await app.close();
    sqlite.close();
  });

  it("rejects an invalid OAuth state", async () => {
    const dataDir = tempDataDir(tempDirs);
    const { app, sqlite } = await createTestApp({ dataDir });

    const response = await app.inject({
      method: "GET",
      url: "/api/auth/google/callback?code=abc&state=not-a-real-state",
    });
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain("invalid");

    await app.close();
    sqlite.close();
  });

  it("exchanges a valid callback without storing tokens in the response", async () => {
    const dataDir = tempDataDir(tempDirs);
    const { app, sqlite, secretStore } = await createTestApp({
      dataDir,
      googleOAuthAdapters: {
        exchangeCode: async () => ({
          access_token: "access-from-google",
          refresh_token: "refresh-from-google",
          expiry_date: Date.now() + 3600_000,
        }),
        lookupAccountId: async () => "user-123",
      },
    });

    const start = await app.inject({ method: "POST", url: "/api/auth/google/start" });
    const state = new URL(start.json().authorizationUrl).searchParams.get("state");

    const callback = await app.inject({
      method: "GET",
      url: `/api/auth/google/callback?code=ok-code&state=${state}`,
    });
    expect(callback.statusCode).toBe(200);
    expect(callback.body).not.toContain("access-from-google");
    expect(callback.body).not.toContain("refresh-from-google");

    const stored = await secretStore.getSecret("google-oauth:user-123");
    expect(stored).toContain("access-from-google");

    const status = await app.inject({ method: "GET", url: "/api/auth/google/status" });
    expect(status.json()).toMatchObject({ connected: true, accountId: "user-123" });
    expect(JSON.stringify(status.json())).not.toContain("access-from-google");

    await app.close();
    sqlite.close();
  });
});