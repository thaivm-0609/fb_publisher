import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { KeytarSecretStore } from "../src/security/secret-store.js";

class FakeKeytar {
  passwords = new Map<string, string>();

  async setPassword(_service: string, account: string, password: string): Promise<void> {
    if (Buffer.byteLength(password) > 2400) {
      throw new Error("The stub received bad data.");
    }
    this.passwords.set(account, password);
  }

  async getPassword(_service: string, account: string): Promise<string | null> {
    return this.passwords.get(account) ?? null;
  }

  async deletePassword(_service: string, account: string): Promise<boolean> {
    return this.passwords.delete(account);
  }
}

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("KeytarSecretStore", () => {
  it("keeps small secrets in the credential store and encrypts large tokens on disk", async () => {
    const secretsDir = fs.mkdtempSync(path.join(os.tmpdir(), "fb-secrets-"));
    dirs.push(secretsDir);
    const keytar = new FakeKeytar();
    const store = new KeytarSecretStore(keytar, secretsDir);
    const large = JSON.stringify({
      access_token: "a".repeat(2000),
      refresh_token: "r".repeat(2000),
    });

    await store.setSecret("meta-user:1", "short-token");
    await store.setSecret("lark-oauth:ou_user", large);

    expect(keytar.passwords.get("meta-user:1")).toBe("short-token");
    expect(keytar.passwords.has("lark-oauth:ou_user")).toBe(false);
    expect(fs.readdirSync(secretsDir).some((name) => name.endsWith(".bin"))).toBe(true);
    expect(await store.getSecret("lark-oauth:ou_user")).toBe(large);

    await store.deleteSecret("lark-oauth:ou_user");
    expect(await store.getSecret("lark-oauth:ou_user")).toBeNull();
    expect(fs.readdirSync(secretsDir).filter((name) => name.endsWith(".bin"))).toHaveLength(0);
  });
});
