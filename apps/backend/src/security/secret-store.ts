import type { AppConfig } from "../config/env.js";

export type SecretStore = {
  setSecret(ref: string, value: string): Promise<void>;
  getSecret(ref: string): Promise<string | null>;
  deleteSecret(ref: string): Promise<void>;
};

const SERVICE = "FacebookPublisher";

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
  constructor(private readonly keytar: KeytarLike) {}

  async setSecret(ref: string, value: string): Promise<void> {
    await this.keytar.setPassword(SERVICE, ref, value);
  }

  async getSecret(ref: string): Promise<string | null> {
    return this.keytar.getPassword(SERVICE, ref);
  }

  async deleteSecret(ref: string): Promise<void> {
    await this.keytar.deletePassword(SERVICE, ref);
  }
}

export async function createSecretStore(config: AppConfig): Promise<SecretStore> {
  if (config.NODE_ENV === "test") {
    return new MemorySecretStore();
  }

  try {
    const keytar = await import("keytar");
    return new KeytarSecretStore(keytar.default ?? keytar);
  } catch {
    console.warn(
      "Windows Credential Manager (keytar) is unavailable; Google tokens will not persist across restarts. See docs/google-setup.md.",
    );
    return new MemorySecretStore();
  }
}