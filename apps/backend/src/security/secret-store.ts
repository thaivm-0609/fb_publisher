import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AppConfig } from "../config/env.js";

export type SecretStore = {
  setSecret(ref: string, value: string): Promise<void>;
  getSecret(ref: string): Promise<string | null>;
  deleteSecret(ref: string): Promise<void>;
};

const SERVICE = "FacebookPublisher";
const FILE_KEY_ACCOUNT = "secret-file-key";
/** Windows Credential Manager rejects blobs larger than about 2560 bytes. */
const MAX_CREDENTIAL_BYTES = 2400;

export class MemorySecretStore implements SecretStore {
  private readonly secrets = new Map<string, string>();

  async setSecret(ref: string, value: string): Promise<void> {
    this.secrets.set(ref, value);
  }

  async getSecret(ref: string): Promise<string | null> {
    return this.secrets.get(ref) ?? null;
  }

  async deleteSecret(ref: string): Promise<void> {
    this.secrets.delete(ref);
  }
}

type KeytarLike = {
  setPassword(service: string, account: string, password: string): Promise<void>;
  getPassword(service: string, account: string): Promise<string | null>;
  deletePassword(service: string, account: string): Promise<boolean>;
};

export class KeytarSecretStore implements SecretStore {
  constructor(
    private readonly keytar: KeytarLike,
    private readonly secretsDir?: string,
  ) {}

  async setSecret(ref: string, value: string): Promise<void> {
    if (Buffer.byteLength(value) <= MAX_CREDENTIAL_BYTES) {
      this.deleteFile(ref);
      await this.keytar.setPassword(SERVICE, ref, value);
      return;
    }
    if (!this.secretsDir) {
      throw new Error("The Lark token is too large for Windows Credential Manager.");
    }
    await this.keytar.deletePassword(SERVICE, ref);
    const key = await this.fileKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    fs.mkdirSync(this.secretsDir, { recursive: true });
    fs.writeFileSync(this.filePath(ref), Buffer.concat([iv, tag, encrypted]));
  }

  async getSecret(ref: string): Promise<string | null> {
    const file = this.secretsDir ? this.filePath(ref) : null;
    if (file && fs.existsSync(file)) {
      const blob = fs.readFileSync(file);
      const iv = blob.subarray(0, 12);
      const tag = blob.subarray(12, 28);
      const data = blob.subarray(28);
      const decipher = createDecipheriv("aes-256-gcm", await this.fileKey(), iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    }
    return this.keytar.getPassword(SERVICE, ref);
  }

  async deleteSecret(ref: string): Promise<void> {
    this.deleteFile(ref);
    await this.keytar.deletePassword(SERVICE, ref);
  }

  private filePath(ref: string): string {
    const name = createHash("sha256").update(ref).digest("hex");
    return path.join(this.secretsDir ?? "", `${name}.bin`);
  }

  private deleteFile(ref: string): void {
    if (!this.secretsDir) {
      return;
    }
    fs.rmSync(this.filePath(ref), { force: true });
  }

  private async fileKey(): Promise<Buffer> {
    let raw = await this.keytar.getPassword(SERVICE, FILE_KEY_ACCOUNT);
    if (!raw) {
      raw = randomBytes(32).toString("base64");
      await this.keytar.setPassword(SERVICE, FILE_KEY_ACCOUNT, raw);
    }
    const key = Buffer.from(raw, "base64");
    if (key.length !== 32) {
      throw new Error("The local secret key is invalid.");
    }
    return key;
  }
}

export async function createSecretStore(config: AppConfig): Promise<SecretStore> {
  if (config.NODE_ENV === "test") {
    return new MemorySecretStore();
  }

  try {
    const keytar = await import("keytar");
    return new KeytarSecretStore(
      keytar.default ?? keytar,
      path.join(config.DATA_DIR, "secrets"),
    );
  } catch {
    console.warn(
      "Windows Credential Manager (keytar) is unavailable; Lark tokens will not persist across restarts. See docs/lark-setup.md.",
    );
    return new MemorySecretStore();
  }
}