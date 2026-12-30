import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM encryption for OAuth tokens stored in Postgres (`health_connections`).
 *
 * - Key comes from HEALTH_TOKEN_ENCRYPTION_KEY (32 bytes, base64 or 64-char hex).
 * - Values written when no key is configured are stored as plaintext so local
 *   development keeps working; production deployments should always set the key.
 * - Legacy plaintext rows (without the `enc:v1:` prefix) are read transparently.
 */
const PREFIX = "enc:v1:";

function getKey(): Buffer | null {
  const raw = process.env.HEALTH_TOKEN_ENCRYPTION_KEY?.trim();
  if (!raw) return null;

  const key = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, "hex")
    : Buffer.from(raw, "base64");

  return key.length === 32 ? key : null;
}

export function isTokenEncryptionConfigured(): boolean {
  return getKey() !== null;
}

export function encryptToken(plaintext: string): string {
  const key = getKey();
  if (!key) return plaintext;

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString("base64url")}.${authTag.toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function decryptToken(stored: string): string {
  if (!stored.startsWith(PREFIX)) return stored;

  const key = getKey();
  if (!key) {
    throw new Error(
      "HEALTH_TOKEN_ENCRYPTION_KEY is required to decrypt stored OAuth tokens.",
    );
  }

  const [ivB64, tagB64, ciphertextB64] = stored.slice(PREFIX.length).split(".");
  if (!ivB64 || !tagB64 || !ciphertextB64) {
    throw new Error("Malformed encrypted token value.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));

  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextB64, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
