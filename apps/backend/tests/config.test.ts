import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/env.js";

describe("loadConfig", () => {
  it("applies defaults and resolves database path", () => {
    const config = loadConfig({
      NODE_ENV: "test",
      DATA_DIR: "C:\\tmp\\fb-publisher-test",
    });
    expect(config.HOST).toBe("127.0.0.1");
    expect(config.PORT).toBe(3789);
    expect(config.DEFAULT_TIMEZONE).toBe("Asia/Ho_Chi_Minh");
    expect(config.META_GRAPH_API_VERSION).toBe("v27.0");
    expect(config.SCHEDULER_INTERVAL_MS).toBe(12_000);
    expect(config.MAX_LOCAL_LATENESS_MINUTES).toBe(1440);
    expect(config.larkRedirectUri).toBe("http://127.0.0.1:3789/api/auth/lark/callback");
    expect(config.metaRedirectUri).toBe("http://127.0.0.1:3789/api/auth/meta/callback");
    expect(config.databasePath).toBe("C:\\tmp\\fb-publisher-test\\app.db");
  });

  it("rejects non-localhost host", () => {
    expect(() =>
      loadConfig({
        HOST: "0.0.0.0",
        DATA_DIR: "C:\\tmp\\fb-publisher-test",
      }),
    ).toThrow();
  });
});