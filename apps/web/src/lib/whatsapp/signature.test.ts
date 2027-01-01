// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  computeWhatsAppSignature,
  verifyWhatsAppSignature,
} from "./signature";

describe("WhatsApp webhook signature verification", () => {
  const secret = "test-app-secret";
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });

  it("computes Meta's sha256= HMAC format over the raw body", () => {
    const sig = computeWhatsAppSignature(body, secret);
    expect(sig).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(computeWhatsAppSignature(Buffer.from(body), secret)).toBe(sig);
  });

  it("accepts a valid signature", () => {
    const sig = computeWhatsAppSignature(body, secret);
    expect(verifyWhatsAppSignature(body, sig, secret)).toBe(true);
  });

  it("rejects tampered bodies, wrong secrets, and malformed headers", () => {
    const sig = computeWhatsAppSignature(body, secret);
    expect(verifyWhatsAppSignature(body + " ", sig, secret)).toBe(false);
    expect(verifyWhatsAppSignature(body, sig, "other-secret")).toBe(false);
    expect(verifyWhatsAppSignature(body, "sha256=deadbeef", secret)).toBe(false);
    expect(verifyWhatsAppSignature(body, "not-a-signature", secret)).toBe(false);
    expect(verifyWhatsAppSignature(body, null, secret)).toBe(false);
    expect(verifyWhatsAppSignature(body, sig, null)).toBe(false);
    expect(verifyWhatsAppSignature("", sig, secret)).toBe(false);
  });
});
