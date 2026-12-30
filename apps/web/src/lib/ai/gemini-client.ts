import "server-only";

import { GoogleGenAI } from "@google/genai";

/**
 * Shared Gemini / Vertex AI client factory.
 *
 * - Default: Gemini Developer API using GEMINI_API_KEY.
 * - PHI/BAA deployments: set GEMINI_USE_VERTEX_AI=true (+ GOOGLE_CLOUD_PROJECT,
 *   GOOGLE_CLOUD_LOCATION) to call Vertex AI with Application Default Credentials.
 */
export function isVertexAiEnabled(): boolean {
  return process.env.GEMINI_USE_VERTEX_AI === "true";
}

export function isGeminiConfigured(): boolean {
  if (isVertexAiEnabled()) {
    return Boolean(process.env.GOOGLE_CLOUD_PROJECT);
  }
  return Boolean(process.env.GEMINI_API_KEY);
}

export function createGeminiClient(): GoogleGenAI {
  if (isVertexAiEnabled()) {
    const project = process.env.GOOGLE_CLOUD_PROJECT;
    if (!project) {
      throw new Error(
        "GOOGLE_CLOUD_PROJECT is required when GEMINI_USE_VERTEX_AI=true.",
      );
    }
    return new GoogleGenAI({
      vertexai: true,
      project,
      location: process.env.GOOGLE_CLOUD_LOCATION || "us-central1",
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({ apiKey });
}
