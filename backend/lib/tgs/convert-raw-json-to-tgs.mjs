import { lottieToTgsBuffer } from "./compress-tgs.mjs";
import { validateLottieForTelegram } from "./validate-tgs.mjs";

const MAX_RAW_JSON_BYTES = 4 * 1024 * 1024;

/**
 * Convert a parsed raw Bodymovin/Lottie JSON object into a Telegram-ready
 * .tgs Buffer. Validates against the same constraints used for our generated
 * stickers and rejects unsupported features before compression.
 */
export function convertRawLottieJsonToTgs(json) {
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    const error = new Error("Lottie payload must be a JSON object");
    error.statusCode = 400;
    throw error;
  }

  const normalized = {
    ...json,
    tgs: 1,
    fr: Number(json.fr) === 60 ? 60 : json.fr,
  };

  const result = validateLottieForTelegram(normalized);

  if (!result.ok) {
    const error = new Error("Lottie JSON is not Telegram-compliant: " + result.errors.join("; "));
    error.statusCode = 422;
    error.errors = result.errors;
    throw error;
  }

  return lottieToTgsBuffer(normalized);
}

/**
 * Parse a raw JSON buffer guarded by an upper size limit. Used to keep
 * arbitrary uploads from blowing up memory before we even validate.
 */
export function parseLottieJsonBuffer(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    throw Object.assign(new Error("Expected a Buffer"), { statusCode: 400 });
  }

  if (buffer.byteLength === 0) {
    throw Object.assign(new Error("Lottie JSON is empty"), { statusCode: 400 });
  }

  if (buffer.byteLength > MAX_RAW_JSON_BYTES) {
    throw Object.assign(
      new Error(`Lottie JSON exceeds ${MAX_RAW_JSON_BYTES} bytes`),
      { statusCode: 413 },
    );
  }

  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    throw Object.assign(new Error("Lottie JSON is not valid JSON"), { statusCode: 400 });
  }
}
