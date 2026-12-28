// @vitest-environment node
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import {
  ImageValidationError,
  detectImageMimeFromMagicBytes,
  validateAndStripPrescriptionImage,
} from "./sanitize";

vi.mock("server-only", () => ({}));

describe("validateAndStripPrescriptionImage", () => {
  it("rejects spoofed or non-JPEG/PNG magic bytes", async () => {
    const fakePdf = Buffer.from("%PDF-1.4\nfake content");
    expect(detectImageMimeFromMagicBytes(fakePdf)).toBeNull();

    await expect(validateAndStripPrescriptionImage(fakePdf)).rejects.toThrow(
      ImageValidationError,
    );
  });

  it("strips EXIF metadata from JPEG and preserves valid dimensions", async () => {
    const jpegWithExif = await sharp({
      create: {
        width: 120,
        height: 80,
        channels: 3,
        background: { r: 248, g: 250, b: 249 },
      },
    })
      .jpeg()
      .withMetadata({
        exif: {
          IFD0: { Make: "SyntheticTestCamera", Model: "DemoPhone" },
        },
      })
      .toBuffer();

    const sanitized = await validateAndStripPrescriptionImage(jpegWithExif);
    expect(sanitized.mimeType).toBe("image/jpeg");
    expect(sanitized.extension).toBe("jpg");
    expect(sanitized.widthPx).toBe(120);
    expect(sanitized.heightPx).toBe(80);
    expect(sanitized.sha256Hex).toMatch(/^[a-f0-9]{64}$/);

    const outMeta = await sharp(sanitized.buffer).metadata();
    expect(outMeta.exif).toBeUndefined();
  });

  it("accepts valid PNG images", async () => {
    const png = await sharp({
      create: {
        width: 64,
        height: 64,
        channels: 4,
        background: { r: 23, g: 105, b: 87, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const sanitized = await validateAndStripPrescriptionImage(png);
    expect(sanitized.mimeType).toBe("image/png");
    expect(sanitized.extension).toBe("png");
  });
});
