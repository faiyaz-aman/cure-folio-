import { createHmac, timingSafeEqual } from "node:crypto";

/** Compute the X-Hub-Signature-256 header value for a raw webhook body. */
export function computeWhatsAppSignature(
  rawBody: string | Buffer,
  appSecret: string,
): string {
  const digest = createHmac("sha256", appSecret).update(rawBody).digest("hex");
  return `sha256=${digest}`;
}

/**
 * Verify Meta's X-Hub-Signature-256 header against the raw request body.
 * Uses a constant-time comparison and rejects malformed/missing headers.
 */
export function verifyWhatsAppSignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined,
  appSecret: string | null | undefined,
): boolean {
  if (!rawBody || !signatureHeader || !appSecret) return false;
  const expected = computeWhatsAppSignature(rawBody, appSecret);
  const provided = signatureHeader.trim();
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}
