import { afterEach, describe, expect, it } from "vitest";
import { createTestApp, removeDirs, tempDataDir } from "./helpers.js";

const tempDirs: string[] = [];

afterEach(() => {
  removeDirs(tempDirs);
});

describe("GET /api/health", () => {
  it("returns ok when database is migrated", async () => {
    const dataDir = tempDataDir(tempDirs);
    const { app, sqlite } = await createTestApp({ dataDir });

    const response = await app.inject({
      method: "GET",
      url: "/api/health",
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.status).toBe("ok");
    expect(body.database).toBe("ok");
    expect(body.version).toBe("0.1.0");
    expect(typeof body.uptimeSeconds).toBe("number");
    expect(body.pairingRequired).toBe(true);

    await app.close();
    sqlite.close();
  });
});