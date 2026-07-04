import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { probeMediaFile } from "./sticker-ffmpeg.mjs";

function parseFrameRate(value) {
  const normalized = String(value ?? "").trim();

  if (!normalized || normalized === "0/0") {
    return 0;
  }

  if (!normalized.includes("/")) {
    return Number(normalized) || 0;
  }

  const [left, right] = normalized.split("/");
  const numerator = Number(left);
  const denominator = Number(right);

  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return 0;
  }

  return numerator / denominator;
}

function normalizeStickerFormat(fileName) {
  const extension = path.extname(String(fileName ?? "")).toLowerCase();

  if (extension === ".webm") {
    return "webm";
  }

  if (extension === ".tgs") {
    return "tgs";
  }

  if (extension === ".json") {
    return "lottie";
  }

  return null;
}

function ensureArray(value) {
  return Array.isArray(value) ? value : [];
}

function gzipSize(buffer) {
  return zlib.gzipSync(buffer).byteLength;
}

function walkLottieLayers(animation) {
  const layers = ensureArray(animation?.layers);
  const queued = [...layers];
  const allLayers = [];

  while (queued.length > 0) {
    const layer = queued.shift();

    if (!layer || typeof layer !== "object") {
      continue;
    }

    allLayers.push(layer);
    const nestedLayers = ensureArray(layer?.layers);
    queued.push(...nestedLayers);
  }

  return allLayers;
}

function walkLottieShapes(shapes, visitor) {
  for (const shape of ensureArray(shapes)) {
    if (!shape || typeof shape !== "object") {
      continue;
    }

    visitor(shape);

    if (Array.isArray(shape.it)) {
      walkLottieShapes(shape.it, visitor);
    }
  }
}

function containsLottieExpression(value) {
  if (!value || typeof value !== "object") {
    return false;
  }

  if (!Array.isArray(value) && typeof value.x === "string") {
    return true;
  }

  return Object.values(value).some((nested) => containsLottieExpression(nested));
}

export function buildStickerValidationSummary({ format, ok, errors, warnings = [], metadata = {} }) {
  return {
    ok,
    format,
    errors,
    warnings,
    metadata,
  };
}

export async function validateVideoSticker(filePath) {
  const errors = [];
  const warnings = [];
  const stats = await fs.promises.stat(filePath);
  const probe = await probeMediaFile(filePath);
  const streams = ensureArray(probe?.streams);
  const videoStream = streams.find((stream) => String(stream?.codec_type) === "video") ?? null;
  const audioStream = streams.find((stream) => String(stream?.codec_type) === "audio") ?? null;
  const width = Number(videoStream?.width) || 0;
  const height = Number(videoStream?.height) || 0;
  const fps = parseFrameRate(videoStream?.avg_frame_rate ?? videoStream?.r_frame_rate);
  const duration = Number(videoStream?.duration ?? probe?.format?.duration) || 0;
  const codec = String(videoStream?.codec_name ?? "").trim() || null;

  if (!videoStream) {
    errors.push("Video stream is missing");
  }

  if (codec !== "vp9") {
    errors.push("WEBM sticker must use the VP9 codec");
  }

  if (audioStream) {
    errors.push("WEBM sticker must not contain an audio stream");
  }

  if (duration > 3) {
    errors.push("WEBM sticker duration must be 3 seconds or less");
  }

  if (fps > 30) {
    errors.push("WEBM sticker FPS must be 30 or less");
  }

  if (Math.max(width, height) !== 512 || Math.min(width, height) > 512) {
    errors.push("WEBM sticker must have one side exactly 512px and the other side no larger than 512px");
  }

  if (stats.size > 256 * 1024) {
    errors.push("WEBM sticker file size must be 256 KB or less");
  }

  if (duration === 0) {
    warnings.push("Duration could not be detected");
  }

  return buildStickerValidationSummary({
    format: "webm",
    ok: errors.length === 0,
    errors,
    warnings,
    metadata: {
      sizeBytes: stats.size,
      width,
      height,
      duration,
      fps,
      codec,
    },
  });
}

export function validateTgsLikeBuffer(buffer, fileName, options = {}) {
  const format = normalizeStickerFormat(fileName);
  const errors = [];
  const warnings = [];
  let jsonBuffer = buffer;

  if (format === "tgs") {
    try {
      jsonBuffer = zlib.gunzipSync(buffer);
    } catch {
      return buildStickerValidationSummary({
        format: "tgs",
        ok: false,
        errors: ["TGS file could not be decompressed"],
      });
    }
  }

  let animation = null;

  try {
    animation = JSON.parse(jsonBuffer.toString("utf8"));
  } catch {
    return buildStickerValidationSummary({
      format: format === "lottie" ? "tgs" : "tgs",
      ok: false,
      errors: ["Lottie/TGS JSON is invalid"],
    });
  }

  const width = Number(animation?.w) || 0;
  const height = Number(animation?.h) || 0;
  const fps = Number(animation?.fr) || 0;
  const inPoint = Number(animation?.ip) || 0;
  const outPoint = Number(animation?.op) || 0;
  const frameCount = Math.max(0, outPoint - inPoint);
  const duration = fps > 0 ? frameCount / fps : 0;
  const finalGzipSize = format === "tgs" ? buffer.byteLength : gzipSize(jsonBuffer);
  const layers = walkLottieLayers(animation);
  const assets = ensureArray(animation?.assets);

  if (width !== 512 || height !== 512) {
    errors.push("TGS/Lottie stickers must be 512x512");
  }

  if (fps !== 60) {
    errors.push("TGS/Lottie stickers must use 60 FPS");
  }

  if (inPoint !== 0) {
    errors.push("TGS/Lottie stickers must use ip: 0");
  }

  if (outPoint < 60 || outPoint > 180 || frameCount < 60 || frameCount > 180 || duration > 3) {
    errors.push("TGS/Lottie stickers must stay between 60 and 180 frames / 3 seconds");
  }

  if (finalGzipSize > 64 * 1024) {
    errors.push("TGS payload must be 64 KB or less after gzip compression");
  }

  if (assets.some((asset) => typeof asset?.p === "string" || typeof asset?.u === "string")) {
    errors.push("Raster image assets are not supported in TGS stickers");
  }

  if (layers.some((layer) => Number(layer?.ty) === 5 || layer?.t !== undefined)) {
    errors.push("Text layers are not supported in TGS stickers");
  }

  if (layers.some((layer) => Number(layer?.ddd) === 1)) {
    errors.push("3D layers are not supported in TGS stickers");
  }

  if (layers.some((layer) => layer?.hasMask === true || ensureArray(layer?.masksProperties).length > 0)) {
    errors.push("Masks are not supported in TGS stickers");
  }

  if (layers.some((layer) => ensureArray(layer?.ef).length > 0)) {
    errors.push("Layer effects are not supported in TGS stickers");
  }

  let hasRepeater = false;
  let hasMergePaths = false;

  for (const layer of layers) {
    walkLottieShapes(layer?.shapes, (shape) => {
      const type = String(shape?.ty).toLowerCase();
      if (type === "rp") hasRepeater = true;
      if (type === "mm") hasMergePaths = true;
    });
  }

  if (hasRepeater) {
    errors.push("Repeaters are not supported in TGS stickers");
  }

  if (hasMergePaths) {
    errors.push("Merge paths are not supported in TGS stickers");
  }

  if (containsLottieExpression(animation)) {
    errors.push("Expressions are not supported in TGS stickers");
  }

  const emojiList = ensureArray(options?.emojiList).filter(Boolean);

  if (emojiList.length === 0) {
    errors.push("At least one emoji is required for every sticker");
  }

  return buildStickerValidationSummary({
    format: "tgs",
    ok: errors.length === 0,
    errors,
    warnings,
    metadata: {
      sizeBytes: format === "tgs" ? buffer.byteLength : jsonBuffer.byteLength,
      width,
      height,
      duration,
      fps,
      frameCount,
      finalGzipSize,
      lottieJson: animation,
    },
  });
}

export function detectStickerAssetFormat(fileName) {
  const format = normalizeStickerFormat(fileName);

  if (format === "webm" || format === "tgs") {
    return format;
  }

  if (format === "lottie") {
    return "tgs";
  }

  return null;
}
