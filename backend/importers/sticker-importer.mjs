import path from "node:path";
import yauzl from "yauzl";
import { ZIP_IMPORT_LIMITS, isIgnorableZipEntry, normalizeZipEntryPath, readStreamToBuffer } from "../lib/zip-safety.mjs";

const stickerExtensions = new Set([".webm", ".tgs", ".json"]);
const previewExtensions = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function openZip(filePath) {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, {
      lazyEntries: true,
      validateEntrySizes: true,
      autoClose: true,
    }, (error, zipFile) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(zipFile);
    });
  });
}

function openZipEntryStream(zipFile, entry) {
  return new Promise((resolve, reject) => {
    zipFile.openReadStream(entry, (error, stream) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(stream);
    });
  });
}

function compareNatural(left, right) {
  return left.localeCompare(right, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

function normalizeList(value) {
  return Array.isArray(value) ? value.map((item) => String(item ?? "").trim()).filter(Boolean) : [];
}

function normalizeManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return null;
  }

  return {
    title: String(manifest.title ?? "").trim() || "Untitled Sticker Pack",
    description: String(manifest.description ?? "").trim(),
    format: String(manifest.format ?? "").trim().toLowerCase() || null,
    hero: String(manifest.hero ?? "").trim() || null,
    stickers: Array.isArray(manifest.stickers)
      ? manifest.stickers
        .filter((item) => item && typeof item === "object")
        .map((item, index) => ({
          id: String(item.id ?? path.basename(String(item.file ?? ""), path.extname(String(item.file ?? ""))) ?? `sticker-${index + 1}`).trim() || `sticker-${index + 1}`,
          file: String(item.file ?? "").trim(),
          preview: String(item.preview ?? "").trim() || null,
          emoji: normalizeList(item.emoji),
          keywords: normalizeList(item.keywords),
          title: String(item.title ?? "").trim() || null,
        }))
      : [],
  };
}

export async function parseStickerZipArchive(filePath) {
  const zipFile = await openZip(filePath);
  const entries = [];

  const archiveResult = await new Promise((resolve, reject) => {
    let totalEntries = 0;
    let totalBytes = 0;
    let settled = false;

    const finish = (value, error) => {
      if (settled) {
        return;
      }

      settled = true;
      zipFile.removeAllListeners();

      if (error) {
        reject(error);
      } else {
        resolve(value);
      }
    };

    zipFile.on("entry", async (entry) => {
      try {
        totalEntries += 1;

        if (totalEntries > ZIP_IMPORT_LIMITS.maxEntries) {
          throw new Error(`ZIP contains too many files. Limit: ${ZIP_IMPORT_LIMITS.maxEntries}`);
        }

        const entryPath = normalizeZipEntryPath(entry.fileName);

        if (entry.fileName.endsWith("/") || isIgnorableZipEntry(entryPath)) {
          zipFile.readEntry();
          return;
        }

        const stream = await openZipEntryStream(zipFile, entry);
        const maxBytes = entryPath === "manifest.json" ? ZIP_IMPORT_LIMITS.maxManifestBytes : ZIP_IMPORT_LIMITS.maxMetadataBytes;
        const buffer = await readStreamToBuffer(stream, maxBytes);
        totalBytes += buffer.byteLength;

        if (totalBytes > ZIP_IMPORT_LIMITS.maxExtractedBytes) {
          throw new Error(`ZIP extracted size exceeds the ${ZIP_IMPORT_LIMITS.maxExtractedBytes} byte limit`);
        }

        entries.push({
          path: entryPath,
          name: path.posix.basename(entryPath),
          extension: path.extname(entryPath).toLowerCase(),
          buffer,
        });

        zipFile.readEntry();
      } catch (error) {
        finish(null, error);
      }
    });

    zipFile.on("end", () => {
      finish({
        entries,
      });
    });

    zipFile.on("error", (error) => {
      finish(null, error);
    });

    zipFile.readEntry();
  });

  const manifestEntry = archiveResult.entries.find((entry) => entry.path === "manifest.json") ?? null;
  const manifest = manifestEntry ? normalizeManifest(JSON.parse(manifestEntry.buffer.toString("utf8"))) : null;
  const stickerFiles = archiveResult.entries
    .filter((entry) => stickerExtensions.has(entry.extension))
    .sort((left, right) => compareNatural(left.path, right.path));
  const previewFilesByPath = new Map(
    archiveResult.entries
      .filter((entry) => previewExtensions.has(entry.extension))
      .map((entry) => [entry.path, entry]),
  );

  const derivedStickers = manifest?.stickers?.length
    ? manifest.stickers.map((sticker, index) => {
        const stickerFile = stickerFiles.find((candidate) => candidate.path === sticker.file);

        return {
          id: sticker.id,
          title: sticker.title ?? sticker.id,
          emoji: sticker.emoji,
          keywords: sticker.keywords,
          file: stickerFile ?? null,
          preview: sticker.preview ? previewFilesByPath.get(sticker.preview) ?? null : null,
          order: index,
        };
      })
    : stickerFiles.map((entry, index) => {
        const baseName = path.posix.basename(entry.path, entry.extension);
        const preview = [...previewFilesByPath.values()].find((candidate) =>
          path.posix.basename(candidate.path, candidate.extension) === baseName) ?? null;

        return {
          id: baseName,
          title: baseName.replace(/[_-]+/g, " ").trim() || `Sticker ${index + 1}`,
          emoji: [],
          keywords: [],
          file: entry,
          preview,
          order: index,
        };
      });

  const stickers = derivedStickers.filter((item) => item.file);

  return {
    title: manifest?.title ?? "Untitled Sticker Pack",
    description: manifest?.description ?? "",
    format: manifest?.format ?? null,
    heroId: manifest?.hero ?? stickers[0]?.id ?? null,
    stickers: stickers.map((item) => ({
      id: item.id,
      title: item.title,
      emoji: item.emoji,
      keywords: item.keywords,
      order: item.order,
      fileName: item.file.name,
      filePath: item.file.path,
      fileBuffer: item.file.buffer,
      previewFileName: item.preview?.name ?? null,
      previewBuffer: item.preview?.buffer ?? null,
    })),
  };
}
