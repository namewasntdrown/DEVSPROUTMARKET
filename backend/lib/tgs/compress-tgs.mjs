import zlib from "node:zlib";

const TELEGRAM_TGS_MAX_BYTES = 64 * 1024;

/**
 * Serialize a Lottie object → minified JSON → gzip level 9 → Buffer.
 * Throws with a clear error if the resulting .tgs exceeds Telegram's 64 KB.
 */
export function lottieToTgsBuffer(lottie) {
  const json = JSON.stringify(lottie);
  const buffer = zlib.gzipSync(Buffer.from(json, "utf8"), { level: 9 });

  if (buffer.length > TELEGRAM_TGS_MAX_BYTES) {
    const error = new Error(
      `Generated TGS is too large (${buffer.length} bytes > ${TELEGRAM_TGS_MAX_BYTES}). Simplify shapes/layers.`,
    );
    error.statusCode = 422;
    error.code = "TGS_TOO_LARGE";
    error.sizeBytes = buffer.length;
    throw error;
  }

  return buffer;
}

export function getTelegramTgsMaxBytes() {
  return TELEGRAM_TGS_MAX_BYTES;
}
