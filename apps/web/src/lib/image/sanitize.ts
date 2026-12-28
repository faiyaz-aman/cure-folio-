import "server-only";

import { createHash } from "node:crypto";
import sharp from "sharp";
import { MAX_UPLOAD_BYTES } from "@/lib/schemas/domain";

export const MAX_IMAGE_DIMENSION = 12_000;
export const MAX_IMAGE_PIXELS = 40_000_000; // Decompression-bomb protection

export interface SanitizedImageResult {
  buffer: Buffer;
  mimeType: "image/jpeg" | "image/png";
  extension: "jpg" | "png";
  widthPx: number;
  heightPx: number;
  byteSize: number;
  sha256Hex: string;
}

export class ImageValidationError extends Error {
  constructor(
    public readonly code:
      | "EMPTY_FILE"
      | "TOO_LARGE"
      | "INVALID_MIME"
      | "DECODE_FAILED"
      | "INVALID_DIMENSIONS",
    message: string,
  ) {
    super(message);
    this.name = "ImageValidationError";
  }
}

/** Sniff JPEG/PNG magic bytes directly (never trusts client-supplied Content-Type). */
export function detectImageMimeFromMagicBytes(
  bytes: Uint8Array,
): "image/jpeg" | "image/png" | null {
  if (bytes.length < 8) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  return null;
}

/**
 * Validates size, magic-byte MIME, and decoded dimensions, strips EXIF/metadata,
 * normalizes orientation (.rotate()), and computes SHA-256 checksum.
 */
export async function validateAndStripPrescriptionImage(
  input: Buffer,
): Promise<SanitizedImageResult> {
  if (input.byteLength === 0) {
    throw new ImageValidationError("EMPTY_FILE", "Uploaded file is empty.");
  }
  if (input.byteLength > MAX_UPLOAD_BYTES) {
    throw new ImageValidationError(
      "TOO_LARGE",
      "Image exceeds the 10 MB upload limit.",
    );
  }

  const mimeType = detectImageMimeFromMagicBytes(input);
  if (!mimeType) {
    throw new ImageValidationError(
      "INVALID_MIME",
      "Only valid JPEG and PNG image files are permitted.",
    );
  }

  let output: Buffer;
  let widthPx: number;
  let heightPx: number;

  try {
    const pipeline = sharp(input, {
      limitInputPixels: MAX_IMAGE_PIXELS,
      failOn: "error",
    }).rotate(); // auto-orient before stripping EXIF orientation tag

    const meta = await pipeline.metadata();
    widthPx = meta.width ?? 0;
    heightPx = meta.height ?? 0;

    if (
      widthPx <= 0 ||
      heightPx <= 0 ||
      widthPx > MAX_IMAGE_DIMENSION ||
      heightPx > MAX_IMAGE_DIMENSION
    ) {
      throw new ImageValidationError(
        "INVALID_DIMENSIONS",
        "Image dimensions are invalid or exceed safe limits.",
      );
    }

    // Re-encode without metadata so EXIF/GPS/camera tags are completely removed.
    output =
      mimeType === "image/jpeg"
        ? await pipeline.jpeg({ quality: 92, mozjpeg: false }).toBuffer()
        : await pipeline.png().toBuffer();

    const outMeta = await sharp(output).metadata();
    widthPx = outMeta.width ?? widthPx;
    heightPx = outMeta.height ?? heightPx;
  } catch (err) {
    if (err instanceof ImageValidationError) throw err;
    throw new ImageValidationError(
      "DECODE_FAILED",
      "Image could not be safely decoded.",
    );
  }

  const sha256Hex = createHash("sha256").update(output).digest("hex");

  return {
    buffer: output,
    mimeType,
    extension: mimeType === "image/jpeg" ? "jpg" : "png",
    widthPx,
    heightPx,
    byteSize: output.byteLength,
    sha256Hex,
  };
}
