import path from "node:path";
import yauzl from "yauzl";
import { ZIP_IMPORT_LIMITS, isIgnorableZipEntry, normalizeZipEntryPath, readStreamToBuffer } from "../lib/zip-safety.mjs";

const imageExtensions = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]);
const previewCanvasSize = 1024;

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

function assertEntryCount(count) {
  if (count > ZIP_IMPORT_LIMITS.maxEntries) {
    const error = new Error(`ZIP contains too many files. Limit: ${ZIP_IMPORT_LIMITS.maxEntries}`);
    error.code = "ZIP_TOO_MANY_ENTRIES";
    throw error;
  }
}

function assertExtractedBytes(totalBytes) {
  if (totalBytes > ZIP_IMPORT_LIMITS.maxExtractedBytes) {
    const error = new Error(`ZIP extracted size exceeds the ${ZIP_IMPORT_LIMITS.maxExtractedBytes} byte limit`);
    error.code = "ZIP_TOO_LARGE";
    throw error;
  }
}

function normalizeAttributes(metadata) {
  return Array.isArray(metadata?.attributes)
    ? metadata.attributes
      .filter((attribute) => attribute && typeof attribute === "object")
      .map((attribute) => ({
        trait_type: String(attribute.trait_type ?? attribute.type ?? "").trim(),
        value: attribute.value,
      }))
      .filter((attribute) => attribute.trait_type)
    : [];
}

function compareBaseNames(left, right) {
  return left.localeCompare(right, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

function normalizeDisplayName(value, fallback) {
  const normalized = String(value ?? "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return normalized || fallback;
}

function toStableId(value, fallback) {
  const normalized = String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized || fallback;
}

function parseGenerateRuleShape(rules) {
  if (!rules || typeof rules !== "object" || Array.isArray(rules)) {
    return {};
  }

  return rules;
}

function resolveGroupRule(rules, groupName) {
  const normalizedRules = parseGenerateRuleShape(rules);
  const arrayCandidate = Array.isArray(normalizedRules.groups)
    ? normalizedRules.groups.find((group) => {
        if (!group || typeof group !== "object") {
          return false;
        }

        return normalizeDisplayName(group.name ?? group.id, "") === groupName;
      }) ?? null
    : null;

  if (arrayCandidate) {
    return arrayCandidate;
  }

  if (normalizedRules.groups && typeof normalizedRules.groups === "object" && !Array.isArray(normalizedRules.groups)) {
    const objectCandidate = normalizedRules.groups[groupName] ?? normalizedRules.groups[toStableId(groupName, groupName)];

    if (objectCandidate && typeof objectCandidate === "object") {
      return objectCandidate;
    }
  }

  return null;
}

function resolveVariantRule(groupRule, variantName) {
  if (!groupRule || typeof groupRule !== "object") {
    return null;
  }

  const arrayCandidate = Array.isArray(groupRule.variants)
    ? groupRule.variants.find((variant) => {
        if (!variant || typeof variant !== "object") {
          return false;
        }

        return normalizeDisplayName(variant.name ?? variant.id, "") === variantName;
      }) ?? null
    : null;

  if (arrayCandidate) {
    return arrayCandidate;
  }

  if (groupRule.variants && typeof groupRule.variants === "object" && !Array.isArray(groupRule.variants)) {
    const objectCandidate = groupRule.variants[variantName] ?? groupRule.variants[toStableId(variantName, variantName)];

    if (objectCandidate && typeof objectCandidate === "object") {
      return objectCandidate;
    }
  }

  return null;
}

function getGenerateCombinationCapacity(groups) {
  return groups.reduce((total, group) => {
    const nextTotal = total * Math.max(1, group.variants.length);
    return Number.isSafeInteger(nextTotal) ? nextTotal : Number.MAX_SAFE_INTEGER;
  }, 1);
}

function buildGeneratePreviewSelections(groups, previewCount) {
  const safeCount = Math.max(0, Math.min(previewCount, getGenerateCombinationCapacity(groups)));
  const selections = [];

  for (let previewIndex = 0; previewIndex < safeCount; previewIndex += 1) {
    let remainder = previewIndex;
    const layers = groups.map((group) => {
      const variantsLength = Math.max(1, group.variants.length);
      const variantIndex = remainder % variantsLength;
      remainder = Math.floor(remainder / variantsLength);
      return {
        groupId: group.id,
        groupName: group.name,
        ...group.variants[variantIndex],
      };
    });

    selections.push({
      tokenIndex: previewIndex,
      baseName: `preview-${previewIndex + 1}`,
      itemName: `Preview #${previewIndex + 1}`,
      sourceImagePath: `generated/preview-${previewIndex + 1}.svg`,
      sourceMetadataPath: `generated/preview-${previewIndex + 1}.json`,
      attributes: layers.map((layer) => ({
        trait_type: layer.groupName,
        value: layer.value,
      })),
      metadata: {
        preview: true,
        attributes: layers.map((layer) => ({
          trait_type: layer.groupName,
          value: layer.value,
        })),
      },
      renderLayers: layers.map((layer) => ({
        groupId: layer.groupId,
        groupName: layer.groupName,
        variantId: layer.id,
        variantName: layer.name,
        entryPath: layer.entryPath,
      })),
    });
  }

  return selections;
}

function bufferToDataUri(buffer, contentType) {
  const encoded = Buffer.isBuffer(buffer) ? buffer.toString("base64") : Buffer.from(buffer).toString("base64");
  return `data:${contentType};base64,${encoded}`;
}

async function readJsonEntry(zipFile, entry, maxBytes, label) {
  const stream = await openZipEntryStream(zipFile, entry);
  const buffer = await readStreamToBuffer(stream, maxBytes);

  try {
    const parsed = JSON.parse(buffer.toString("utf8"));

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`${label} must contain a JSON object`);
    }

    return parsed;
  } catch (error) {
    const wrapped = new Error(`${label} contains invalid JSON`);
    wrapped.cause = error;
    throw wrapped;
  }
}

async function findZipEntry(zipFile, targetEntryPath) {
  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      zipFile.removeListener("entry", onEntry);
      zipFile.removeListener("end", onEnd);
      zipFile.removeListener("error", onError);
    };

    const onError = (error) => {
      if (settled) {
        return;
      }

      settled = true;
      cleanup();
      reject(error);
    };

    const onEnd = () => {
      if (settled) {
        return;
      }

      settled = true;
      cleanup();
      resolve(null);
    };

    const onEntry = (entry) => {
      try {
        const entryPath = normalizeZipEntryPath(entry.fileName);

        if (isIgnorableZipEntry(entryPath) || entry.fileName.endsWith("/")) {
          zipFile.readEntry();
          return;
        }

        if (entryPath === targetEntryPath) {
          settled = true;
          cleanup();
          resolve(entry);
          return;
        }

        zipFile.readEntry();
      } catch (error) {
        onError(error);
      }
    };

    zipFile.on("entry", onEntry);
    zipFile.once("end", onEnd);
    zipFile.once("error", onError);
    zipFile.readEntry();
  });
}

export async function readZipEntryBuffer(filePath, entryPath, maxBytes = 50 * 1024 * 1024) {
  const normalizedPath = normalizeZipEntryPath(entryPath);
  const zipFile = await openZip(filePath);

  try {
    const entry = await findZipEntry(zipFile, normalizedPath);

    if (!entry) {
      return null;
    }

    const stream = await openZipEntryStream(zipFile, entry);
    const buffer = await readStreamToBuffer(stream, maxBytes);
    return {
      buffer,
      entryPath: normalizedPath,
    };
  } finally {
    zipFile.close();
  }
}

export function getEntryContentType(entryPath) {
  const extension = path.posix.extname(String(entryPath ?? "")).toLowerCase();

  switch (extension) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".svg":
      return "image/svg+xml";
    case ".json":
      return "application/json; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

export async function renderGeneratePreviewSvg(filePath, renderLayers) {
  if (!Array.isArray(renderLayers) || renderLayers.length === 0) {
    throw new Error("Generate preview requires at least one layer");
  }

  const imageElements = [];

  for (const layer of renderLayers) {
    const entry = await readZipEntryBuffer(filePath, layer.entryPath);

    if (!entry) {
      throw new Error(`Layer image "${layer.entryPath}" is missing from the source archive`);
    }

    imageElements.push(
      `<image href="${bufferToDataUri(entry.buffer, getEntryContentType(layer.entryPath))}" x="0" y="0" width="${previewCanvasSize}" height="${previewCanvasSize}" preserveAspectRatio="xMidYMid slice" />`,
    );
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${previewCanvasSize}" height="${previewCanvasSize}" viewBox="0 0 ${previewCanvasSize} ${previewCanvasSize}">`,
    `<rect width="${previewCanvasSize}" height="${previewCanvasSize}" fill="transparent" />`,
    ...imageElements,
    "</svg>",
  ].join("");

  return Buffer.from(svg, "utf8");
}

export async function importUploadArchiveFromZip(filePath) {
  const zipFile = await openZip(filePath);
  let entryCount = 0;
  let extractedBytes = 0;
  let manifest = null;
  const imageEntries = new Map();
  const metadataEntries = new Map();

  return new Promise((resolve, reject) => {
    const fail = (error) => {
      zipFile.close();
      reject(error);
    };

    zipFile.on("error", fail);

    zipFile.on("entry", async (entry) => {
      try {
        const entryPath = normalizeZipEntryPath(entry.fileName);

        if (isIgnorableZipEntry(entryPath)) {
          zipFile.readEntry();
          return;
        }

        if (entry.fileName.endsWith("/")) {
          zipFile.readEntry();
          return;
        }

        entryCount += 1;
        assertEntryCount(entryCount);
        extractedBytes += Number(entry.uncompressedSize) || 0;
        assertExtractedBytes(extractedBytes);

        if (entryPath === "manifest.json") {
          manifest = await readJsonEntry(zipFile, entry, ZIP_IMPORT_LIMITS.maxManifestBytes, "manifest.json");
          zipFile.readEntry();
          return;
        }

        if (entryPath.startsWith("images/")) {
          const extension = path.posix.extname(entryPath).toLowerCase();

          if (!imageExtensions.has(extension)) {
            throw new Error(`Unsupported image file "${entryPath}"`);
          }

          const baseName = path.posix.basename(entryPath, extension);

          if (!baseName) {
            throw new Error(`Image file "${entryPath}" has an invalid name`);
          }

          if (imageEntries.has(baseName)) {
            throw new Error(`Duplicate image "${baseName}" in ZIP`);
          }

          imageEntries.set(baseName, {
            path: entryPath,
            extension,
          });
          zipFile.readEntry();
          return;
        }

        if (entryPath.startsWith("metadata/")) {
          if (path.posix.extname(entryPath).toLowerCase() !== ".json") {
            throw new Error(`Metadata file "${entryPath}" must be a JSON file`);
          }

          const baseName = path.posix.basename(entryPath, ".json");

          if (!baseName) {
            throw new Error(`Metadata file "${entryPath}" has an invalid name`);
          }

          if (metadataEntries.has(baseName)) {
            throw new Error(`Duplicate metadata "${baseName}" in ZIP`);
          }

          const metadata = await readJsonEntry(zipFile, entry, ZIP_IMPORT_LIMITS.maxMetadataBytes, entryPath);
          metadataEntries.set(baseName, {
            path: entryPath,
            metadata,
          });
          zipFile.readEntry();
          return;
        }

        throw new Error(`Unexpected file "${entryPath}" in ZIP. Expected "images/*" or "metadata/*".`);
      } catch (error) {
        fail(error);
      }
    });

    zipFile.once("end", () => {
      try {
        if (imageEntries.size === 0) {
          throw new Error("ZIP must contain at least one image in the images/ directory");
        }

        if (metadataEntries.size === 0) {
          throw new Error("ZIP must contain at least one metadata JSON file in the metadata/ directory");
        }

        const missingMetadata = [...imageEntries.keys()].filter((baseName) => !metadataEntries.has(baseName));
        const missingImages = [...metadataEntries.keys()].filter((baseName) => !imageEntries.has(baseName));

        if (missingMetadata.length > 0) {
          throw new Error(`Missing metadata for: ${missingMetadata.slice(0, 5).join(", ")}`);
        }

        if (missingImages.length > 0) {
          throw new Error(`Missing images for: ${missingImages.slice(0, 5).join(", ")}`);
        }

        const orderedBaseNames = [...imageEntries.keys()].sort(compareBaseNames);
        const items = orderedBaseNames.map((baseName, index) => {
          const imageEntry = imageEntries.get(baseName);
          const metadataEntry = metadataEntries.get(baseName);
          const attributes = normalizeAttributes(metadataEntry.metadata);

          return {
            tokenIndex: index,
            baseName,
            itemName: String(metadataEntry.metadata.name ?? "").trim() || `Item ${index + 1}`,
            sourceImagePath: imageEntry.path,
            sourceMetadataPath: metadataEntry.path,
            attributes,
            metadata: metadataEntry.metadata,
          };
        });

        resolve({
          items,
          summary: {
            format: "paired_upload_zip_v1",
            itemCount: items.length,
            imageCount: imageEntries.size,
            metadataCount: metadataEntries.size,
            sampleItems: items.slice(0, 8).map((item) => ({
              tokenIndex: item.tokenIndex,
              baseName: item.baseName,
              itemName: item.itemName,
              attributesCount: item.attributes.length,
            })),
            manifest: manifest
              ? {
                  name: typeof manifest.name === "string" ? manifest.name : null,
                  symbol: typeof manifest.symbol === "string" ? manifest.symbol : null,
                  description: typeof manifest.description === "string" ? manifest.description : null,
                }
              : null,
          },
        });
      } catch (error) {
        reject(error);
      }
    });

    zipFile.readEntry();
  });
}

export async function importGenerateLayersFromZip(filePath, options = {}) {
  const zipFile = await openZip(filePath);
  let entryCount = 0;
  let extractedBytes = 0;
  let manifest = null;
  let rules = null;
  const groups = new Map();

  return new Promise((resolve, reject) => {
    const fail = (error) => {
      zipFile.close();
      reject(error);
    };

    zipFile.on("error", fail);

    zipFile.on("entry", async (entry) => {
      try {
        const entryPath = normalizeZipEntryPath(entry.fileName);

        if (isIgnorableZipEntry(entryPath) || entry.fileName.endsWith("/")) {
          zipFile.readEntry();
          return;
        }

        entryCount += 1;
        assertEntryCount(entryCount);
        extractedBytes += Number(entry.uncompressedSize) || 0;
        assertExtractedBytes(extractedBytes);

        if (entryPath === "manifest.json") {
          manifest = await readJsonEntry(zipFile, entry, ZIP_IMPORT_LIMITS.maxManifestBytes, "manifest.json");
          zipFile.readEntry();
          return;
        }

        if (entryPath === "rules.json") {
          rules = await readJsonEntry(zipFile, entry, ZIP_IMPORT_LIMITS.maxManifestBytes, "rules.json");
          zipFile.readEntry();
          return;
        }

        if (!entryPath.startsWith("layers/")) {
          throw new Error(`Unexpected file "${entryPath}" in ZIP. Expected "layers/<group>/<variant>.png".`);
        }

        const extension = path.posix.extname(entryPath).toLowerCase();

        if (!imageExtensions.has(extension)) {
          throw new Error(`Unsupported layer asset "${entryPath}"`);
        }

        const parts = entryPath.split("/");

        if (parts.length !== 3) {
          throw new Error(`Layer asset "${entryPath}" must use "layers/<group>/<variant>.<ext>" format`);
        }

        const rawGroupName = parts[1];
        const rawVariantName = path.posix.basename(parts[2], extension);

        if (!rawGroupName || !rawVariantName) {
          throw new Error(`Layer asset "${entryPath}" has an invalid group or variant name`);
        }

        const groupName = normalizeDisplayName(rawGroupName, `Group ${groups.size + 1}`);
        const variantName = normalizeDisplayName(rawVariantName, `Variant ${entryCount}`);
        const groupId = toStableId(groupName, `group-${groups.size + 1}`);
        const variantId = toStableId(variantName, `${groupId}-variant-${entryCount}`);
        const existingGroup = groups.get(groupName) ?? {
          id: groupId,
          name: groupName,
          variants: [],
        };

        if (existingGroup.variants.some((variant) => variant.name.toLowerCase() === variantName.toLowerCase())) {
          throw new Error(`Duplicate layer variant "${variantName}" in group "${groupName}"`);
        }

        existingGroup.variants.push({
          id: variantId,
          name: variantName,
          value: variantName,
          weight: 1,
          imageUrl: null,
          entryPath,
        });
        groups.set(groupName, existingGroup);
        zipFile.readEntry();
      } catch (error) {
        fail(error);
      }
    });

    zipFile.once("end", () => {
      try {
        const parsedRules = parseGenerateRuleShape(rules);
        const orderedGroups = [...groups.values()]
          .sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: "base" }))
          .map((group, groupIndex) => {
            const groupRule = resolveGroupRule(parsedRules, group.name);
            const variants = [...group.variants]
              .sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: "base" }))
              .map((variant, variantIndex) => {
                const variantRule = resolveVariantRule(groupRule, variant.name);

                return {
                  id: variant.id || `${group.id}-variant-${variantIndex + 1}`,
                  name: variant.name,
                  value: normalizeDisplayName(variantRule?.value ?? variant.value, variant.name),
                  weight: Math.max(0, Number(variantRule?.weight ?? variant.weight ?? 1) || 0),
                  imageUrl: null,
                  entryPath: variant.entryPath,
                };
              });

            return {
              id: group.id || `trait-group-${groupIndex + 1}`,
              name: group.name,
              required: Boolean(groupRule?.required ?? true),
              variants,
            };
          });

        if (orderedGroups.length === 0) {
          throw new Error("ZIP must contain at least one layer group in the layers/ directory");
        }

        if (orderedGroups.some((group) => group.variants.length === 0)) {
          throw new Error("Every layer group must contain at least one variant image");
        }

        const maxUniqueCombinations = getGenerateCombinationCapacity(orderedGroups);
        const previewCount = Math.min(
          Math.max(1, Number(options.previewCount) || 12),
          maxUniqueCombinations,
        );
        const items = buildGeneratePreviewSelections(orderedGroups, previewCount);

        resolve({
          items,
          summary: {
            format: "generate_layers_zip_v1",
            groupCount: orderedGroups.length,
            variantCount: orderedGroups.reduce((sum, group) => sum + group.variants.length, 0),
            layerCount: orderedGroups.reduce((sum, group) => sum + group.variants.length, 0),
            previewCount: items.length,
            maxUniqueCombinations,
            sampleItems: items.slice(0, 8).map((item) => ({
              tokenIndex: item.tokenIndex,
              baseName: item.baseName,
              itemName: item.itemName,
              attributesCount: item.attributes.length,
            })),
            manifest: manifest
              ? {
                  name: typeof manifest.name === "string" ? manifest.name : null,
                  symbol: typeof manifest.symbol === "string" ? manifest.symbol : null,
                  description: typeof manifest.description === "string" ? manifest.description : null,
                }
              : null,
            traits: orderedGroups.map((group) => ({
              id: group.id,
              name: group.name,
              required: group.required,
              variants: group.variants.map((variant) => ({
                id: variant.id,
                name: variant.name,
                value: variant.value,
                weight: variant.weight,
                imageUrl: null,
                entryPath: variant.entryPath,
              })),
            })),
          },
        });
      } catch (error) {
        reject(error);
      }
    });

    zipFile.readEntry();
  });
}
