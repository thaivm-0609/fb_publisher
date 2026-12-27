import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import type { AppConfig } from "../config/env.js";

export function resolvePairingSecret(config: AppConfig): string {
  if (config.LOCAL_PAIRING_SECRET) {
    return config.LOCAL_PAIRING_SECRET;
  }
  const filePath = path.join(config.DATA_DIR, "pairing.txt");
  if (fs.existsSync(filePath)) {
    const existing = fs.readFileSync(filePath, "utf8").trim();
    if (existing.length >= 16) {
      return existing;
    }
  }
  const generated = randomBytes(24).toString("base64url");
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  fs.writeFileSync(filePath, `${generated}\n`, { encoding: "utf8" });
  return generated;
}

export function pairingFilePath(config: AppConfig): string {
  return path.join(config.DATA_DIR, "pairing.txt");
}