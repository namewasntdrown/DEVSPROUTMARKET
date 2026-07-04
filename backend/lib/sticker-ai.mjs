import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";

function createAiError(message, statusCode = 500) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeBackgroundMode(backgroundMode) {
  const value = String(backgroundMode ?? "").trim().toLowerCase();

  if (!value) {
    return "simple plain background";
  }

  if (value === "transparent") {
    return "transparent-looking simple background";
  }

  return value;
}

function ensureTmpDir() {
  const targetDir = path.join(os.tmpdir(), "onmint-stickers");
  return fs.promises.mkdir(targetDir, { recursive: true }).then(() => targetDir);
}

function isAbsoluteHttpUrl(value) {
  return /^https?:\/\//i.test(String(value ?? "").trim());
}

function normalizeReferenceUrls(input) {
  const urls = Array.isArray(input?.referenceImageUrls)
    ? input.referenceImageUrls
    : input?.referenceImageUrl
      ? [input.referenceImageUrl]
      : [];

  return urls.map((value) => String(value ?? "").trim()).filter(isAbsoluteHttpUrl).slice(0, 3);
}

async function fetchImageAsInline(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw createAiError(`Failed to fetch reference image: ${response.status}`, 502);
  }

  const contentType = String(response.headers.get("content-type") || "image/png").split(";")[0].trim();
  const arrayBuffer = await response.arrayBuffer();
  const imageBytes = Buffer.from(arrayBuffer).toString("base64");

  return { imageBytes, mimeType: contentType };
}

export function buildNormalizedStickerPrompt(input = {}) {
  const subject = String(input.character ?? input.subject ?? "").trim() || "expressive sticker character";
  const emotion = String(input.emotion ?? "").trim();
  const action = String(input.action ?? "").trim() || "subtle looping motion";
  const style = String(input.style ?? "").trim() || "bold mascot sticker, thick outline";
  const negativePrompt = String(input.negativePrompt ?? "").trim();
  const backgroundMode = normalizeBackgroundMode(input.backgroundMode);
  const emotionClause = emotion ? ` Emotion: ${emotion}.` : "";
  const negativeClause = negativePrompt
    ? ` Avoid: ${negativePrompt}. Also avoid text, watermark, logos, extra characters, complex backgrounds, and camera motion.`
    : " Avoid text, watermark, logos, extra characters, detailed backgrounds, and complex camera motion.";

  return `Create a loopable Telegram video sticker animation. Square composition, centered character, clean silhouette, simple motion, no text, no watermark, no logo, ${backgroundMode}. Subject: ${subject}.${emotionClause} Action: ${action}. Style: ${style}. Duration target: 3 seconds max. Motion should loop smoothly with one clear action and an expressive face.${negativeClause}`;
}

// ---------- Cost hints (cents per clip) ----------

const PROVIDER_COST_CENTS = {
  mock: 0,
  luma: 25,
  google_veo: 20,
  google_veo_fast: 60,
};

export function getProviderCostCentsPerClip(providerName, useFastModel = false) {
  const normalized = String(providerName ?? "").trim().toLowerCase();

  if (normalized === "google_veo" && useFastModel) {
    return PROVIDER_COST_CENTS.google_veo_fast;
  }

  return PROVIDER_COST_CENTS[normalized] ?? 30;
}

// ---------- Mock provider ----------

class MockAiVideoProvider {
  constructor() {
    this.name = "mock";
    this.jobs = new Map();
  }

  async createStickerVideo(input) {
    const generationId = randomUUID();
    const subject = String(input.subject ?? input.character ?? "sticker").trim() || "sticker";
    const action = String(input.action ?? "loop").trim() || "loop";
    const createdAt = Date.now();
    this.jobs.set(generationId, { status: "dreaming", createdAt, subject, action });

    return { generationId };
  }

  async getGenerationStatus(generationId) {
    const job = this.jobs.get(String(generationId));

    if (!job) {
      throw createAiError("Mock sticker generation job not found", 404);
    }

    return {
      status: Date.now() - job.createdAt > 250 ? "completed" : "running",
    };
  }

  async downloadGeneration(generationId) {
    const job = this.jobs.get(String(generationId));

    if (!job) {
      throw createAiError("Mock sticker generation job not found", 404);
    }

    const targetDir = await ensureTmpDir();
    const outputPath = path.join(targetDir, `${generationId}.svg`);
    const label = `${job.subject} ${job.action}`.slice(0, 42);
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="128" fill="#0f172a"/>
  <circle cx="256" cy="256" r="176" fill="#3b82f6"/>
  <circle cx="196" cy="220" r="24" fill="#f8fafc"/>
  <circle cx="316" cy="220" r="24" fill="#f8fafc"/>
  <circle cx="196" cy="220" r="10" fill="#0f172a"/>
  <circle cx="316" cy="220" r="10" fill="#0f172a"/>
  <path d="M182 312c28 28 120 28 148 0" stroke="#f8fafc" stroke-width="22" stroke-linecap="round" fill="none"/>
  <text x="256" y="430" text-anchor="middle" font-family="Arial, sans-serif" font-size="28" fill="#e2e8f0">${label.replace(/[<&>]/g, "")}</text>
</svg>`;
    await fs.promises.writeFile(outputPath, svg, "utf8");

    return outputPath;
  }
}

// ---------- Luma provider (Ray 2 Flash) ----------

class LumaAiVideoProvider {
  constructor(apiKey) {
    if (!apiKey) {
      throw createAiError("LUMA_API_KEY is missing", 500);
    }

    this.name = "luma";
    this.apiKey = apiKey;
    this.baseUrl = "https://api.lumalabs.ai/dream-machine/v1";
  }

  async request(pathname, init = {}) {
    const response = await fetch(`${this.baseUrl}${pathname}`, {
      ...init,
      headers: {
        accept: "application/json",
        authorization: `Bearer ${this.apiKey}`,
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw createAiError(payload?.message || payload?.detail || "Luma request failed", response.status || 502);
    }

    return payload;
  }

  async createStickerVideo(input) {
    const referenceUrls = normalizeReferenceUrls(input);
    const body = {
      prompt: input.prompt,
      model: "ray-flash-2",
      aspect_ratio: "1:1",
      resolution: "540p",
      duration: "5s",
      loop: true,
    };

    if (referenceUrls[0]) {
      body.keyframes = {
        frame0: {
          type: "image",
          url: referenceUrls[0],
        },
      };
    }

    const generation = await this.request("/generations", {
      method: "POST",
      body: JSON.stringify(body),
    });

    return {
      generationId: String(generation?.id ?? "").trim(),
    };
  }

  async getGenerationStatus(generationId) {
    const generation = await this.request(`/generations/${encodeURIComponent(String(generationId))}`);
    const state = String(generation?.state ?? "").trim().toLowerCase();

    return {
      status: state === "completed"
        ? "completed"
        : state === "failed"
          ? "failed"
          : "running",
      outputUrl: typeof generation?.assets?.video === "string" ? generation.assets.video : null,
      errorMessage: generation?.failure_reason ? String(generation.failure_reason) : null,
    };
  }

  async downloadGeneration(generationId) {
    const status = await this.getGenerationStatus(generationId);

    if (status.status !== "completed" || !status.outputUrl) {
      throw createAiError("Luma generation is not ready for download", 409);
    }

    const response = await fetch(status.outputUrl);

    if (!response.ok) {
      throw createAiError("Failed to download generated video from Luma", response.status || 502);
    }

    const targetDir = await ensureTmpDir();
    const outputPath = path.join(targetDir, `${generationId}.mp4`);
    const buffer = Buffer.from(await response.arrayBuffer());
    await fs.promises.writeFile(outputPath, buffer);
    return outputPath;
  }
}

// ---------- Google Veo 3.1 provider ----------

class GoogleVeoAiVideoProvider {
  constructor(apiKey, { useFastModel = false } = {}) {
    if (!apiKey) {
      throw createAiError("GEMINI_API_KEY is missing", 500);
    }

    this.name = useFastModel ? "google_veo_fast" : "google_veo";
    this.useFastModel = Boolean(useFastModel);
    this.apiKey = apiKey;
    this.modelName = useFastModel
      ? (process.env.VEO_FAST_MODEL || "veo-3.1")
      : (process.env.VEO_LITE_MODEL || "veo-3.1-lite");
    this._clientPromise = null;
    this._operations = new Map();
  }

  async _getClient() {
    if (!this._clientPromise) {
      this._clientPromise = import("@google/genai").then((mod) => new mod.GoogleGenAI({ apiKey: this.apiKey }));
    }

    return this._clientPromise;
  }

  async createStickerVideo(input) {
    const referenceUrls = normalizeReferenceUrls(input);
    const inlineImages = [];

    for (const url of referenceUrls) {
      try {
        inlineImages.push(await fetchImageAsInline(url));
      } catch (error) {
        // Reference fetching failures are not fatal — continue with whatever
        // images we have (or pure text-to-video when none remain).
        if (process.env.NODE_ENV !== "production") {
          console.warn("[veo] reference fetch failed:", url, error?.message);
        }
      }
    }

    const client = await this._getClient();
    const request = {
      model: this.modelName,
      prompt: String(input.prompt ?? ""),
      config: {
        numberOfVideos: 1,
        aspectRatio: "1:1",
        durationSeconds: Number(input.durationSeconds || 4),
        generateAudio: false,
        personGeneration: "allow_all",
      },
    };

    if (inlineImages[0]) {
      request.image = inlineImages[0];
    }

    if (inlineImages.length > 1) {
      request.config.referenceImages = inlineImages.slice(1).map((img) => ({ image: img }));
    }

    let operation;

    try {
      operation = await client.models.generateVideos(request);
    } catch (error) {
      throw createAiError(error?.message || "Veo generateVideos failed", Number(error?.status) || 502);
    }

    const opName = String(operation?.name || `veo-op-${randomUUID()}`);
    this._operations.set(opName, operation);

    return { generationId: opName };
  }

  async _refreshOperation(generationId) {
    const client = await this._getClient();
    const stored = this._operations.get(String(generationId));
    const ref = stored ?? { name: String(generationId) };

    try {
      const next = await client.operations.getVideosOperation({ operation: ref });
      this._operations.set(String(generationId), next);
      return next;
    } catch (error) {
      throw createAiError(error?.message || "Veo operation lookup failed", Number(error?.status) || 502);
    }
  }

  async getGenerationStatus(generationId) {
    const op = await this._refreshOperation(generationId);

    if (op?.error) {
      return {
        status: "failed",
        errorMessage: typeof op.error?.message === "string" ? op.error.message : "Veo reported an error",
      };
    }

    if (!op?.done) {
      return { status: "running" };
    }

    return { status: "completed" };
  }

  async downloadGeneration(generationId) {
    const op = await this._refreshOperation(generationId);

    if (!op?.done) {
      throw createAiError("Veo generation is not ready for download", 409);
    }

    const video = op.response?.generatedVideos?.[0]?.video;

    if (!video) {
      throw createAiError("Veo operation did not return a video", 502);
    }

    const client = await this._getClient();
    const targetDir = await ensureTmpDir();
    const outputPath = path.join(targetDir, `${String(generationId).replace(/[^a-zA-Z0-9_-]/g, "_")}.mp4`);

    try {
      await client.files.download({ file: video, downloadPath: outputPath });
    } catch (error) {
      // Some SDK builds return bytes instead of writing to disk — fall back.
      const buffer = typeof video.videoBytes === "string"
        ? Buffer.from(video.videoBytes, "base64")
        : null;

      if (!buffer) {
        throw createAiError(error?.message || "Veo video download failed", 502);
      }

      await fs.promises.writeFile(outputPath, buffer);
    }

    return outputPath;
  }
}

// ---------- Fallback wrapper ----------

const FALLBACK_RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

class FallbackAiVideoProvider {
  constructor(primary, fallback) {
    this.name = `${primary.name}+${fallback.name}`;
    this.primary = primary;
    this.fallback = fallback;
    this.providers = {
      [primary.name]: primary,
      [fallback.name]: fallback,
    };
  }

  _isRetryable(error) {
    if (!error) return false;
    if (error.code === "DAILY_BUDGET_EXCEEDED") return true;
    const status = Number(error.statusCode ?? error.status ?? 0);
    return FALLBACK_RETRYABLE_STATUSES.has(status);
  }

  async createStickerVideo(input) {
    try {
      const result = await this.primary.createStickerVideo(input);
      return {
        ...result,
        generationId: `${this.primary.name}:${result.generationId}`,
        providerUsed: this.primary.name,
      };
    } catch (error) {
      if (!this._isRetryable(error)) {
        throw error;
      }

      const result = await this.fallback.createStickerVideo(input);
      return {
        ...result,
        generationId: `${this.fallback.name}:${result.generationId}`,
        providerUsed: this.fallback.name,
      };
    }
  }

  _resolveProvider(generationId) {
    const raw = String(generationId ?? "");
    const colon = raw.indexOf(":");

    if (colon <= 0) {
      return { provider: this.primary, rawId: raw };
    }

    const prefix = raw.slice(0, colon);
    const rest = raw.slice(colon + 1);
    const provider = this.providers[prefix];

    if (!provider) {
      return { provider: this.primary, rawId: raw };
    }

    return { provider, rawId: rest };
  }

  async getGenerationStatus(generationId) {
    const { provider, rawId } = this._resolveProvider(generationId);
    return provider.getGenerationStatus(rawId);
  }

  async downloadGeneration(generationId) {
    const { provider, rawId } = this._resolveProvider(generationId);
    return provider.downloadGeneration(rawId);
  }
}

// ---------- Factory ----------

class UnsupportedAiVideoProvider {
  constructor(providerName, envKey) {
    this.name = providerName;
    this.providerName = providerName;
    this.envKey = envKey;
  }

  async createStickerVideo() {
    throw createAiError(`${this.providerName} provider is not wired in this build yet. Use mock, luma, or google_veo. ${this.envKey ? `Missing provider implementation for ${this.envKey}.` : ""}`.trim(), 501);
  }

  async getGenerationStatus() {
    throw createAiError(`${this.providerName} provider is not wired in this build yet`, 501);
  }

  async downloadGeneration() {
    throw createAiError(`${this.providerName} provider is not wired in this build yet`, 501);
  }
}

function instantiateNamedProvider(providerName, { useFastModel = false } = {}) {
  const normalized = String(providerName ?? "").trim().toLowerCase();

  if (!normalized || normalized === "mock") {
    return new MockAiVideoProvider();
  }

  if (normalized === "luma") {
    return new LumaAiVideoProvider(String(process.env.LUMA_API_KEY || "").trim());
  }

  if (normalized === "veo" || normalized === "google_veo" || normalized === "google_veo_fast") {
    const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
    const fast = useFastModel || normalized === "google_veo_fast";
    return new GoogleVeoAiVideoProvider(apiKey, { useFastModel: fast });
  }

  if (normalized === "openai_sora") {
    return new UnsupportedAiVideoProvider("OpenAI Sora", "OPENAI_API_KEY");
  }

  if (normalized === "replicate") {
    return new UnsupportedAiVideoProvider("Replicate", "REPLICATE_API_TOKEN");
  }

  throw createAiError(`Unknown AI video provider: ${providerName}`, 500);
}

export function getConfiguredAiVideoProviderName() {
  const envValue = String(process.env.AI_VIDEO_PROVIDER || "").trim().toLowerCase();

  if (envValue) {
    return envValue;
  }

  return process.env.NODE_ENV === "production" ? "veo" : "mock";
}

export function createAiVideoProvider({ useFastModel = false } = {}) {
  const providerName = getConfiguredAiVideoProviderName();

  if (providerName === "mock") {
    return new MockAiVideoProvider();
  }

  let primary;

  try {
    primary = instantiateNamedProvider(providerName, { useFastModel });
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[sticker-ai] primary provider init failed, falling back to mock:", error?.message);
    }
    return new MockAiVideoProvider();
  }

  const fallbackName = String(process.env.AI_FALLBACK_PROVIDER || "").trim().toLowerCase();

  if (!fallbackName || fallbackName === "mock" || fallbackName === primary.name) {
    return primary;
  }

  try {
    const fallback = instantiateNamedProvider(fallbackName);
    return new FallbackAiVideoProvider(primary, fallback);
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[sticker-ai] fallback provider init failed, continuing without fallback:", error?.message);
    }
    return primary;
  }
}
