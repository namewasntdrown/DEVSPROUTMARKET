import path from "node:path";

export const ZIP_IMPORT_LIMITS = {
  maxEntries: 10_000,
  maxArchiveBytes: 512 * 1024 * 1024,
  maxExtractedBytes: 2 * 1024 * 1024 * 1024,
  maxManifestBytes: 2 * 1024 * 1024,
  maxMetadataBytes: 2 * 1024 * 1024,
};

export function normalizeZipEntryPath(fileName) {
  const normalized = String(fileName ?? "").replace(/\\/g, "/");
  const trimmed = normalized.replace(/^\/+/, "");
  const resolved = path.posix.normalize(trimmed);

  if (!resolved || resolved === "." || resolved.startsWith("../") || resolved.includes("/../")) {
    const error = new Error(`Unsafe zip entry path "${fileName}"`);
    error.code = "UNSAFE_ZIP_PATH";
    throw error;
  }

  return resolved;
}

export function isIgnorableZipEntry(entryPath) {
  return entryPath.startsWith("__MACOSX/") || path.posix.basename(entryPath).startsWith(".");
}

export async function readStreamToBuffer(readable, maxBytes) {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of readable) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;

    if (maxBytes > 0 && totalBytes > maxBytes) {
      const error = new Error(`Zip entry exceeds the ${maxBytes} byte limit`);
      error.code = "ZIP_ENTRY_TOO_LARGE";
      throw error;
    }

    chunks.push(buffer);
  }

  return Buffer.concat(chunks);
}

