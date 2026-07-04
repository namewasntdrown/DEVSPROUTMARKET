import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath, URL } from "node:url";
import {
  authenticateTelegramSession,
  clearWalletProofChallengeByPayload,
  registerTelegramInitDataNonce,
  cancelPublishJob,
  completeUpload,
  connectSession,
  createStickerGenerationJobs,
  createStickerTemplate,
  createCollection,
  createUploadPresign,
  disconnectSession,
  ensureSession,
  getOrCreateWalletProofChallenge,
  getWalletProofChallenge,
  getCollection,
  getCollectionItemImage,
  getStickerAssetBinary,
  getStickerClaim,
  resolvePublicStickerRef,
  getStickerGenerationJob,
  getStickerGenerationJobBinary,
  getStickerTemplate,
  getDashboardData,
  getHomeData,
  getImportJobItemImage,
  getManageCollection,
  getImportJob,
  getPublishJob,
  getSourceAssetContent,
  getUploadAsset,
  initializeStore,
  listCollections,
  listStickerPacks,
  mintCollection,
  prepareNftCollectionDeploy,
  prepareNftItemFulfillmentTransaction,
  prepareMintTransaction,
  confirmNftCollectionDeploy,
  confirmNftItemFulfillmentTransaction,
  confirmMintTransaction,
  refreshNftCollectionDeploy,
  refreshNftItemFulfillment,
  getTonCollectionMetadata,
  getTonCollectionItemMetadata,
  generateStickerTemplateTgsAssets,
  publishCollectionConfig,
  publishStickerTemplate,
  replaceAllowlist,
  reorderStickerTemplateAssets,
  retryPublishJob,
  startImportJob,
  startBackgroundWorkers,
  updateStickerAsset,
  updateStickerTemplate,
  uploadSourceAssetContent,
  validateStickerSource,
  updateCollectionConfig,
  verifyWalletSession,
  attachStickerTemplateAssets,
  claimStickerPack,
} from "./data/store.mjs";
import { appendSetCookie, applyCorsHeaders, enforceRateLimit, parseCookies, readJsonBody, sendError, sendJson, sendNoContent, serializeCookie } from "./lib/http.mjs";
import { getTelegramStatus, handleTelegramUpdate, isTelegramWebhookAuthorized, validateTelegramInitData } from "./lib/telegram.mjs";
import { buildWalletProofExpiration, createWalletProofPayload, getWalletProofPayloadTtlSeconds, verifyWalletProof } from "./lib/ton-proof.mjs";
import { getHealthSnapshot } from "./lib/health.mjs";
import {
  generateTgsFromPrompt,
  convertRawLottieJsonToTgs,
  parseLottieJsonBuffer,
  getTgsMotionLibrary,
  getRecraftStatus,
  buildRecraftStickerPlan,
  generateRecraftStickerArt,
  analyzeSvgForRig,
  partsSvgToTgsBuffer,
  puppetSvgToTgsBuffer,
  semanticSvgToTgsBuffer,
  summarizePartsRig,
  summarizePuppetRig,
  summarizeSemanticSvgTgs,
  summarizeSvgTgs,
  summarizeVisualSvgTgs,
  svgToTgsBuffer,
  visualSvgToTgsBuffer,
} from "./lib/tgs/index.mjs";

const port = Number(process.env.PORT || 4000);
const host = process.env.HOST || "0.0.0.0";
const SESSION_COOKIE_NAME = "sprout_sid";
const SESSION_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
const backendDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(backendDir, "..");
const distRoot = path.join(projectRoot, "dist");
const indexFilePath = path.join(distRoot, "index.html");
const tgsExportDir = path.join(projectRoot, ".runtime", "tgs-exports");
const TGS_EXPORT_TTL_MS = 60 * 60 * 1000;

const CONTENT_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".zip": "application/zip",
};

function sanitizeFilename(value, fallback = "download.zip") {
  const clean = String(value || fallback).replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 96);
  return clean || fallback;
}

function revokeExpiredTgsExports() {
  fs.promises.readdir(tgsExportDir, { withFileTypes: true })
    .then(async (entries) => {
      const now = Date.now();

      await Promise.all(entries
        .filter((entry) => entry.isFile())
        .map(async (entry) => {
          const filePath = path.join(tgsExportDir, entry.name);
          const stat = await fs.promises.stat(filePath).catch(() => null);

          if (stat && now - stat.mtimeMs > TGS_EXPORT_TTL_MS) {
            await fs.promises.unlink(filePath).catch(() => {});
          }
        }));
    })
    .catch(() => {});
}

function zipToBuffer(zip) {
  return new Promise((resolve, reject) => {
    const chunks = [];

    zip.outputStream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    zip.outputStream.on("error", reject);
    zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));
    zip.end();
  });
}

async function saveTgsZipExport(zip, filename) {
  await fs.promises.mkdir(tgsExportDir, { recursive: true });
  revokeExpiredTgsExports();

  const buffer = await zipToBuffer(zip);
  const id = randomUUID();
  const safeFilename = sanitizeFilename(filename, "onmint_tgs_pack.zip");
  const zipPath = path.join(tgsExportDir, `${id}.zip`);
  const metaPath = path.join(tgsExportDir, `${id}.json`);

  await Promise.all([
    fs.promises.writeFile(zipPath, buffer),
    fs.promises.writeFile(metaPath, JSON.stringify({ filename: safeFilename, createdAt: new Date().toISOString() })),
  ]);

  return {
    id,
    filename: safeFilename,
    sizeBytes: buffer.length,
    downloadUrl: `/api/tgs/exports/${id}`,
  };
}

function handleError(req, res, error) {
  const statusCode = Number(error?.statusCode) || 500;
  const message = error instanceof Error ? error.message : "Unexpected server error";

  if (statusCode >= 500) {
    const payload = {
      level: "error",
      ts: new Date().toISOString(),
      route: req?.url || null,
      method: req?.method || null,
      status: statusCode,
      message,
      code: error?.code || null,
      stack: error?.stack ? String(error.stack).split("\n").slice(0, 6).join("\n") : null,
    };
    console.error(JSON.stringify(payload));
  }

  sendError(res, statusCode, message);
}

function shouldUseSecureCookies(req) {
  const forwardedProto = req.headers["x-forwarded-proto"];

  if (typeof forwardedProto === "string") {
    return forwardedProto.split(",")[0].trim() === "https";
  }

  return false;
}

function getRequestPublicBaseUrl(req) {
  const configured = String(process.env.PUBLIC_APP_URL || process.env.TELEGRAM_MINI_APP_URL || "").trim();

  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  const forwardedHost = typeof req.headers["x-forwarded-host"] === "string"
    ? req.headers["x-forwarded-host"].split(",")[0].trim()
    : "";
  const rawHost = forwardedHost || req.headers.host || "";

  if (!rawHost) {
    return null;
  }

  const forwardedProto = typeof req.headers["x-forwarded-proto"] === "string"
    ? req.headers["x-forwarded-proto"].split(",")[0].trim()
    : "";
  const proto = forwardedProto || (shouldUseSecureCookies(req) ? "https" : "http");
  return `${proto}://${rawHost}`.replace(/\/+$/, "");
}

function setSessionCookie(req, res, sessionId) {
  appendSetCookie(
    res,
    serializeCookie(SESSION_COOKIE_NAME, sessionId, {
      httpOnly: true,
      maxAge: SESSION_COOKIE_MAX_AGE,
      path: "/",
      // Lax is required: Telegram Mini App top-level navigations are cross-site
      // (t.me → onmint.app), and Strict would drop the session on re-open.
      // CSRF on state-changing POSTs is mitigated by CORS allowlist + Telegram
      // initData signature + TON proof + per-route rate limits.
      sameSite: "Lax",
      secure: shouldUseSecureCookies(req),
    }),
  );
}

function getIncomingSessionId(req) {
  const cookies = parseCookies(req);
  return cookies[SESSION_COOKIE_NAME] || null;
}

async function getRequestSession(req, res) {
  const cookies = parseCookies(req);
  const incomingSessionId = cookies[SESSION_COOKIE_NAME] || null;
  const result = await ensureSession(incomingSessionId);

  if (result.isNew || result.sessionId !== incomingSessionId) {
    setSessionCookie(req, res, result.sessionId);
  }

  return result;
}

function resolveDistPath(pathname) {
  const normalizedPath = pathname === "/" ? "/index.html" : pathname;
  const candidatePath = path.resolve(distRoot, `.${decodeURIComponent(normalizedPath)}`);

  if (!candidatePath.startsWith(`${distRoot}${path.sep}`) && candidatePath !== indexFilePath) {
    return null;
  }

  return candidatePath;
}

async function statIfExists(filePath) {
  try {
    return await fs.promises.stat(filePath);
  } catch {
    return null;
  }
}

function streamFile(req, res, filePath) {
  const extension = path.extname(filePath).toLowerCase();
  const contentType = CONTENT_TYPES[extension] || "application/octet-stream";
  const relativePath = path.relative(distRoot, filePath).split(path.sep).join("/");
  const isHtmlEntry = filePath === indexFilePath || extension === ".html";
  const isHashedAsset = relativePath.startsWith("assets/") && /-[A-Za-z0-9_-]{6,}\./.test(path.basename(relativePath));

  const headers = {
    "Content-Type": contentType,
    ...(isHtmlEntry
      ? {
          "Cache-Control": "no-cache, no-store, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        }
      : isHashedAsset
        ? {
            "Cache-Control": "public, max-age=31536000, immutable",
          }
        : {
            "Cache-Control": "public, max-age=3600",
          }),
  };

  res.writeHead(200, headers);

  if (req.method === "HEAD") {
    res.end();
    return;
  }

  fs.createReadStream(filePath).pipe(res);
}

async function serveFrontend(req, res, pathname) {
  if (!["GET", "HEAD"].includes(req.method || "GET")) {
    return false;
  }

  const indexStat = await statIfExists(indexFilePath);

  if (!indexStat?.isFile()) {
    return false;
  }

  const requestedFilePath = resolveDistPath(pathname);

  if (requestedFilePath) {
    const requestedStat = await statIfExists(requestedFilePath);

    if (requestedStat?.isFile()) {
      streamFile(req, res, requestedFilePath);
      return true;
    }
  }

  if (path.extname(pathname)) {
    sendError(res, 404, "Static asset not found");
    return true;
  }

  streamFile(req, res, indexFilePath);
  return true;
}

function parseRequestUrl(req) {
  const rawPath = String(req.url || "/");
  const normalizedPath = rawPath.startsWith("//") ? `/${rawPath.replace(/^\/+/, "")}` : rawPath;
  const hostHeader = typeof req.headers.host === "string" && req.headers.host.trim()
    ? req.headers.host.trim()
    : "localhost";

  try {
    return new URL(normalizedPath || "/", `http://${hostHeader}`);
  } catch {
    return new URL("/", "http://localhost");
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const method = req.method || "GET";
    const requestUrl = parseRequestUrl(req);
    const { pathname, searchParams } = requestUrl;

    applyCorsHeaders(req, res);

    if (method === "OPTIONS") {
      sendNoContent(res);
      return;
    }

    if (method === "GET" && pathname === "/api/health") {
      const snapshot = await getHealthSnapshot();
      sendJson(res, snapshot.ok ? 200 : 503, snapshot);
      return;
    }

    if (method === "GET" && pathname === "/api/tgs/library") {
      sendJson(res, 200, getTgsMotionLibrary());
      return;
    }

    const tgsExportMatch = pathname.match(/^\/api\/tgs\/exports\/([0-9a-f-]{36})$/i);
    if ((method === "GET" || method === "HEAD") && tgsExportMatch) {
      const exportId = tgsExportMatch[1];
      const zipPath = path.join(tgsExportDir, `${exportId}.zip`);
      const metaPath = path.join(tgsExportDir, `${exportId}.json`);

      if (!zipPath.startsWith(`${tgsExportDir}${path.sep}`)) {
        sendError(res, 400, "Invalid export id");
        return;
      }

      const stat = await statIfExists(zipPath);
      if (!stat?.isFile() || Date.now() - stat.mtimeMs > TGS_EXPORT_TTL_MS) {
        await fs.promises.unlink(zipPath).catch(() => {});
        await fs.promises.unlink(metaPath).catch(() => {});
        sendError(res, 404, "TGS export expired");
        return;
      }

      let filename = "onmint_tgs_pack.zip";
      try {
        const meta = JSON.parse(await fs.promises.readFile(metaPath, "utf8"));
        filename = sanitizeFilename(meta?.filename, filename);
      } catch {
        filename = "onmint_tgs_pack.zip";
      }

      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(stat.size),
        "Cache-Control": "private, max-age=3600",
      });

      if (method === "HEAD") {
        res.end();
      } else {
        fs.createReadStream(zipPath).pipe(res);
      }
      return;
    }

    if (method === "GET" && pathname === "/api/recraft/status") {
      sendJson(res, 200, getRecraftStatus());
      return;
    }

    if (method === "POST" && pathname === "/api/recraft/sticker-plan") {
      const body = await readJsonBody(req);
      sendJson(res, 200, buildRecraftStickerPlan(body));
      return;
    }

    if (method === "POST" && pathname === "/api/recraft/analyze-svg") {
      const body = await readJsonBody(req);
      const svg = String(body?.svg || "");

      if (svg.length > 2 * 1024 * 1024) {
        sendError(res, 413, "SVG payload is too large");
        return;
      }

      sendJson(res, 200, analyzeSvgForRig(svg));
      return;
    }

    if (method === "POST" && pathname === "/api/recraft/vector-sticker") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const traceId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const startedAt = Date.now();
      console.info(JSON.stringify({
        level: "info",
        event: "recraft.vector.start",
        traceId,
        mode: body?.mode || null,
        count: Number(body?.count) || null,
        promptChars: String(body?.prompt || "").length,
      }));
      const result = await generateRecraftStickerArt(body);
      console.info(JSON.stringify({
        level: "info",
        event: "recraft.vector.done",
        traceId,
        durationMs: Date.now() - startedAt,
        dryRun: result?.dryRun === true,
        assets: Array.isArray(result?.assets) ? result.assets.length : 0,
        svgAssets: Array.isArray(result?.assets) ? result.assets.filter((asset) => String(asset?.svg || "").trim().startsWith("<svg")).length : 0,
      }));
      sendJson(res, 200, result);
      return;
    }

    if (method === "GET" && pathname === "/api/session") {
      const { session } = await getRequestSession(req, res);
      sendJson(res, 200, { session });
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/generate") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const result = await generateTgsFromPrompt(body?.prompt, {
        action: typeof body?.action === "string" ? body.action : undefined,
        mood: typeof body?.mood === "string" ? body.mood : undefined,
        effect: typeof body?.effect === "string" ? body.effect : undefined,
      });
      const filename = String(body?.filename || `sticker_${result.spec.action}.tgs`).replace(/[^a-zA-Z0-9_.-]/g, "_");
      res.writeHead(200, {
        "Content-Type": "application/x-tgsticker",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(result.buffer.length),
        "X-OnMint-TGS-Action": result.spec.action,
        "X-OnMint-TGS-Mood": result.spec.character.mood,
        "X-OnMint-TGS-Effect": result.spec.effect,
      });
      res.end(result.buffer);
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/generate-pack") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const requestedCount = Math.max(1, Math.min(6, Number(body?.count) || 6));
      const PACK_PRESETS = [
        { suffix: "01_gold_ticket", action: "gold_ticket", mood: "happy", effect: "sparkles" },
        { suffix: "02_treasure_chest", action: "treasure_chest", mood: "surprised", effect: "sparkles" },
        { suffix: "03_wave_hero", action: "wave", mood: "happy", effect: "motion_lines" },
        { suffix: "04_electric_angry", action: "electric_angry", mood: "angry", effect: "auto" },
        { suffix: "05_celebration", action: "celebration", mood: "happy", effect: "sparkles" },
        { suffix: "06_love_hug", action: "heart_hug", mood: "love", effect: "hearts" },
      ].slice(0, requestedCount);

      const yazlMod = await import("yazl");
      const zip = new yazlMod.ZipFile();
      const manifestEntries = [];

      for (const preset of PACK_PRESETS) {
        const result = await generateTgsFromPrompt(body?.prompt, { action: preset.action, mood: preset.mood, effect: preset.effect });
        const fileName = `${preset.suffix}.tgs`;
        zip.addBuffer(result.buffer, fileName, { mtime: new Date(0), compress: false });
        manifestEntries.push({
          file: fileName,
          action: result.spec.action,
          mood: result.spec.character.mood,
          effect: result.spec.effect,
          sizeBytes: result.buffer.length,
        });
      }

      const manifest = {
        note: "Metadata only. Do NOT upload manifest.json to Telegram @Stickers — only upload the .tgs files.",
        prompt: String(body?.prompt ?? ""),
        stickers: manifestEntries,
      };
      zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), "manifest.json", { mtime: new Date(0) });

      zip.end();

      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="onmint_tgs_pack.zip"`,
      });
      zip.outputStream.pipe(res);
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/convert-json") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const chunks = [];

      for await (const chunk of req) {
        chunks.push(chunk);

        if (chunks.reduce((sum, c) => sum + c.length, 0) > 4 * 1024 * 1024) {
          sendError(res, 413, "Lottie JSON exceeds 4MB");
          return;
        }
      }

      const buffer = Buffer.concat(chunks);
      const json = parseLottieJsonBuffer(buffer);
      const tgsBuffer = convertRawLottieJsonToTgs(json);

      res.writeHead(200, {
        "Content-Type": "application/x-tgsticker",
        "Content-Disposition": `attachment; filename="converted.tgs"`,
        "Content-Length": String(tgsBuffer.length),
      });
      res.end(tgsBuffer);
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/from-svg") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const svg = String(body?.svg || "");
      const useClassicCompiler = body?.compiler === "classic" || body?.visual === false;
      const compileOptions = {
        action: typeof body?.action === "string" ? body.action : "idle",
        effect: typeof body?.effect === "string" ? body.effect : "auto",
        durationFrames: Number(body?.durationFrames) || 120,
        fit: Number(body?.fit) || undefined,
        reverseShapes: body?.reverseShapes === true,
        stripBackground: body?.stripBackground !== false,
        edge: typeof body?.edge === "string" ? body.edge : undefined,
        staticBudgetBytes: Number(body?.staticBudgetBytes) || undefined,
        internalMotion: body?.internalMotion === true,
      };
      const result = useClassicCompiler
        ? svgToTgsBuffer(svg, compileOptions)
        : visualSvgToTgsBuffer(svg, compileOptions);
      const filename = String(body?.filename || "recraft_svg_sticker.tgs").replace(/[^a-zA-Z0-9_.-]/g, "_");

      res.writeHead(200, {
        "Content-Type": "application/x-tgsticker",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(result.buffer.length),
      });
      res.end(result.buffer);
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/from-semantic-svg") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const svg = String(body?.svg || "");
      const result = semanticSvgToTgsBuffer(svg, {
        action: typeof body?.action === "string" ? body.action : "idle",
        effect: typeof body?.effect === "string" ? body.effect : "auto",
        durationFrames: Number(body?.durationFrames) || 120,
        fit: Number(body?.fit) || undefined,
        reverseShapes: body?.reverseShapes === true,
        stripBackground: body?.stripBackground !== false,
        semanticPreset: typeof body?.semanticPreset === "string" ? body.semanticPreset : undefined,
        rigPreset: typeof body?.rigPreset === "string" ? body.rigPreset : undefined,
      });
      const filename = String(body?.filename || "recraft_semantic_sticker.tgs").replace(/[^a-zA-Z0-9_.-]/g, "_");

      res.writeHead(200, {
        "Content-Type": "application/x-tgsticker",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(result.buffer.length),
      });
      res.end(result.buffer);
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/from-svg-pack") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const stickers = Array.isArray(body?.stickers) ? body.stickers.slice(0, 6) : [];

      if (stickers.length === 0) {
        sendError(res, 400, "At least one SVG sticker is required");
        return;
      }

      const yazlMod = await import("yazl");
      const zip = new yazlMod.ZipFile();
      const manifestEntries = [];

      for (let i = 0; i < stickers.length; i += 1) {
        const item = stickers[i] && typeof stickers[i] === "object" ? stickers[i] : {};
        const useClassicCompiler = item.compiler === "classic" || item.visual === false || body?.compiler === "classic" || body?.visual === false;
        const compileOptions = {
          action: typeof item.action === "string" ? item.action : "idle",
          effect: typeof item.effect === "string" ? item.effect : "auto",
          durationFrames: Number(item.durationFrames) || 120,
          fit: Number(item.fit) || undefined,
          reverseShapes: item.reverseShapes === true,
          stripBackground: item.stripBackground !== false,
          edge: typeof item.edge === "string" ? item.edge : undefined,
          staticBudgetBytes: Number(item.staticBudgetBytes || body?.staticBudgetBytes) || undefined,
          internalMotion: item.internalMotion === true || body?.internalMotion === true,
        };
        const result = useClassicCompiler
          ? svgToTgsBuffer(String(item.svg || ""), compileOptions)
          : visualSvgToTgsBuffer(String(item.svg || ""), compileOptions);
        const baseName = String(item.name || `sticker_${String(i + 1).padStart(2, "0")}`).replace(/[^a-zA-Z0-9_.-]/g, "_");
        const fileName = baseName.endsWith(".tgs") ? baseName : `${baseName}.tgs`;
        zip.addBuffer(result.buffer, fileName, { mtime: new Date(0), compress: false });
        manifestEntries.push({
          file: fileName,
          action: item.action || "idle",
          effect: item.effect || "auto",
          sizeBytes: result.buffer.length,
          compiler: useClassicCompiler ? "classic-svg" : "visual-svg",
          visualCompiler: result.lottie?.meta?.visualCompiler ?? null,
          internalMotion: result.lottie?.meta?.internalMotion ?? null,
          svgShapeGroups: result.lottie?.meta?.svgShapeGroups ?? null,
          svgTruncated: result.lottie?.meta?.svgTruncated === true,
        });
      }

      console.info(JSON.stringify({
        level: "info",
        event: "tgs.parts_pack.done",
        stickers: manifestEntries.length,
        totalStickerBytes: manifestEntries.reduce((sum, item) => sum + Number(item.sizeBytes || 0), 0),
        maxStickerBytes: manifestEntries.reduce((max, item) => Math.max(max, Number(item.sizeBytes || 0)), 0),
        detectedParts: manifestEntries[0]?.detectedParts?.length ?? null,
      }));

      zip.addBuffer(Buffer.from(JSON.stringify({
        note: "Metadata only. Upload only .tgs files to Telegram @Stickers.",
        source: "recraft_svg",
        stickers: manifestEntries,
      }, null, 2)), "manifest.json", { mtime: new Date(0) });
      zip.end();

      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="onmint_recraft_tgs_pack.zip"`,
      });
      zip.outputStream.pipe(res);
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/from-semantic-svg-pack") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const stickers = Array.isArray(body?.stickers) ? body.stickers.slice(0, 6) : [];

      if (stickers.length === 0) {
        sendError(res, 400, "At least one semantic SVG sticker is required");
        return;
      }

      const yazlMod = await import("yazl");
      const zip = new yazlMod.ZipFile();
      const manifestEntries = [];

      for (let i = 0; i < stickers.length; i += 1) {
        const item = stickers[i] && typeof stickers[i] === "object" ? stickers[i] : {};
        const result = semanticSvgToTgsBuffer(String(item.svg || ""), {
          action: typeof item.action === "string" ? item.action : "idle",
          effect: typeof item.effect === "string" ? item.effect : "auto",
          durationFrames: Number(item.durationFrames) || 120,
          fit: Number(item.fit) || undefined,
          reverseShapes: item.reverseShapes === true,
          stripBackground: item.stripBackground !== false,
          semanticPreset: typeof item.semanticPreset === "string" ? item.semanticPreset : undefined,
          rigPreset: typeof item.rigPreset === "string" ? item.rigPreset : undefined,
        });
        const baseName = String(item.name || `semantic_${String(i + 1).padStart(2, "0")}`).replace(/[^a-zA-Z0-9_.-]/g, "_");
        const fileName = baseName.endsWith(".tgs") ? baseName : `${baseName}.tgs`;
        zip.addBuffer(result.buffer, fileName, { mtime: new Date(0), compress: false });
        manifestEntries.push({
          file: fileName,
          action: item.action || "idle",
          effect: item.effect || "auto",
          sizeBytes: result.buffer.length,
          semanticPreset: result.lottie?.meta?.semanticPreset ?? null,
          semanticRoles: result.lottie?.meta?.semanticRoles ?? [],
          strippedBackgroundGroups: result.lottie?.meta?.strippedBackgroundGroups ?? 0,
          svgShapeGroups: result.lottie?.meta?.svgShapeGroups ?? null,
          svgTruncated: result.lottie?.meta?.svgTruncated === true,
        });
      }

      console.info(JSON.stringify({
        level: "info",
        event: "tgs.semantic_pack.done",
        stickers: manifestEntries.length,
        totalStickerBytes: manifestEntries.reduce((sum, item) => sum + Number(item.sizeBytes || 0), 0),
        maxStickerBytes: manifestEntries.reduce((max, item) => Math.max(max, Number(item.sizeBytes || 0)), 0),
      }));

      zip.addBuffer(Buffer.from(JSON.stringify({
        note: "Metadata only. Upload only .tgs files to Telegram @Stickers.",
        source: "recraft_semantic_svg",
        stickers: manifestEntries,
      }, null, 2)), "manifest.json", { mtime: new Date(0) });
      zip.end();

      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="onmint_semantic_tgs_pack.zip"`,
      });
      zip.outputStream.pipe(res);
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/svg-summary") {
      const body = await readJsonBody(req);
      const summaryOptions = {
        action: typeof body?.action === "string" ? body.action : "idle",
        effect: typeof body?.effect === "string" ? body.effect : "auto",
        durationFrames: Number(body?.durationFrames) || 120,
        staticBudgetBytes: Number(body?.staticBudgetBytes) || undefined,
      };
      sendJson(res, 200, body?.compiler === "classic" || body?.visual === false
        ? summarizeSvgTgs(String(body?.svg || ""), summaryOptions)
        : summarizeVisualSvgTgs(String(body?.svg || ""), summaryOptions));
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/semantic-svg-summary") {
      const body = await readJsonBody(req);
      sendJson(res, 200, summarizeSemanticSvgTgs(String(body?.svg || ""), {
        action: typeof body?.action === "string" ? body.action : "idle",
        effect: typeof body?.effect === "string" ? body.effect : "auto",
        durationFrames: Number(body?.durationFrames) || 120,
        reverseShapes: body?.reverseShapes === true,
        semanticPreset: typeof body?.semanticPreset === "string" ? body.semanticPreset : undefined,
        rigPreset: typeof body?.rigPreset === "string" ? body.rigPreset : undefined,
      }));
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/from-puppet-rig") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const result = puppetSvgToTgsBuffer(String(body?.svg || body?.partsSvg || ""), {
        action: typeof body?.action === "string" ? body.action : "idle",
        effect: typeof body?.effect === "string" ? body.effect : "auto",
        durationFrames: Number(body?.durationFrames) || 120,
        clusterMargin: Number(body?.clusterMargin) || undefined,
        includeFaceParts: body?.includeFaceParts === true,
      });
      const filename = String(body?.filename || "recraft_puppet_sticker.tgs").replace(/[^a-zA-Z0-9_.-]/g, "_");

      res.writeHead(200, {
        "Content-Type": "application/x-tgsticker",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(result.buffer.length),
      });
      res.end(result.buffer);
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/from-puppet-rig-pack-file") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const partsSvg = String(body?.partsSvg || body?.svg || "");
      const stickers = Array.isArray(body?.stickers) ? body.stickers.slice(0, 6) : [];

      if (!partsSvg.trim()) {
        sendError(res, 400, "partsSvg is required");
        return;
      }

      if (stickers.length === 0) {
        sendError(res, 400, "At least one sticker preset is required");
        return;
      }

      const yazlMod = await import("yazl");
      const zip = new yazlMod.ZipFile();
      const manifestEntries = [];

      for (let i = 0; i < stickers.length; i += 1) {
        const item = stickers[i] && typeof stickers[i] === "object" ? stickers[i] : {};
        const result = puppetSvgToTgsBuffer(partsSvg, {
          action: typeof item.action === "string" ? item.action : "idle",
          effect: typeof item.effect === "string" ? item.effect : "auto",
          durationFrames: Number(item.durationFrames) || 120,
          clusterMargin: Number(item.clusterMargin ?? body?.clusterMargin) || undefined,
          includeFaceParts: item.includeFaceParts === true || body?.includeFaceParts === true,
        });
        const baseName = String(item.name || `puppet_${String(i + 1).padStart(2, "0")}`).replace(/[^a-zA-Z0-9_.-]/g, "_");
        const fileName = baseName.endsWith(".tgs") ? baseName : `${baseName}.tgs`;
        zip.addBuffer(result.buffer, fileName, { mtime: new Date(0), compress: false });
        manifestEntries.push({
          file: fileName,
          action: item.action || "idle",
          effect: item.effect || "auto",
          sizeBytes: result.buffer.length,
          detectedParts: result.lottie?.meta?.detectedParts ?? [],
          facePartsRendered: result.lottie?.meta?.facePartsRendered === true,
        });
      }

      zip.addBuffer(Buffer.from(JSON.stringify({
        note: "Metadata only. Upload only .tgs files to Telegram @Stickers.",
        source: "recraft_puppet_rig",
        stickers: manifestEntries,
      }, null, 2)), "manifest.json", { mtime: new Date(0) });

      const exportInfo = await saveTgsZipExport(zip, "onmint_puppet_tgs_pack.zip");
      console.info(JSON.stringify({
        level: "info",
        event: "tgs.puppet_pack_file.done",
        exportId: exportInfo.id,
        stickers: manifestEntries.length,
        zipBytes: exportInfo.sizeBytes,
        totalStickerBytes: manifestEntries.reduce((sum, item) => sum + Number(item.sizeBytes || 0), 0),
        maxStickerBytes: manifestEntries.reduce((max, item) => Math.max(max, Number(item.sizeBytes || 0)), 0),
        detectedParts: manifestEntries[0]?.detectedParts?.length ?? null,
      }));

      sendJson(res, 200, {
        ...exportInfo,
        expiresInSeconds: Math.floor(TGS_EXPORT_TTL_MS / 1000),
        stickers: manifestEntries,
      });
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/puppet-rig-summary") {
      const body = await readJsonBody(req);
      sendJson(res, 200, summarizePuppetRig(String(body?.svg || body?.partsSvg || ""), {
        action: typeof body?.action === "string" ? body.action : "idle",
        effect: typeof body?.effect === "string" ? body.effect : "auto",
        durationFrames: Number(body?.durationFrames) || 120,
        clusterMargin: Number(body?.clusterMargin) || undefined,
        includeFaceParts: body?.includeFaceParts === true,
      }));
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/from-parts-rig") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const result = partsSvgToTgsBuffer(String(body?.svg || ""), {
        action: typeof body?.action === "string" ? body.action : "idle",
        effect: typeof body?.effect === "string" ? body.effect : "auto",
        durationFrames: Number(body?.durationFrames) || 120,
      });
      const filename = String(body?.filename || "recraft_rigged_sticker.tgs").replace(/[^a-zA-Z0-9_.-]/g, "_");

      res.writeHead(200, {
        "Content-Type": "application/x-tgsticker",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(result.buffer.length),
      });
      res.end(result.buffer);
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/from-parts-rig-pack") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const partsSvg = String(body?.partsSvg || body?.svg || "");
      const stickers = Array.isArray(body?.stickers) ? body.stickers.slice(0, 6) : [];

      if (!partsSvg.trim()) {
        sendError(res, 400, "partsSvg is required");
        return;
      }

      if (stickers.length === 0) {
        sendError(res, 400, "At least one sticker preset is required");
        return;
      }

      const yazlMod = await import("yazl");
      const zip = new yazlMod.ZipFile();
      const manifestEntries = [];

      for (let i = 0; i < stickers.length; i += 1) {
        const item = stickers[i] && typeof stickers[i] === "object" ? stickers[i] : {};
        const result = partsSvgToTgsBuffer(partsSvg, {
          action: typeof item.action === "string" ? item.action : "idle",
          effect: typeof item.effect === "string" ? item.effect : "auto",
          durationFrames: Number(item.durationFrames) || 120,
        });
        const baseName = String(item.name || `rig_${String(i + 1).padStart(2, "0")}`).replace(/[^a-zA-Z0-9_.-]/g, "_");
        const fileName = baseName.endsWith(".tgs") ? baseName : `${baseName}.tgs`;
        zip.addBuffer(result.buffer, fileName, { mtime: new Date(0), compress: false });
        manifestEntries.push({
          file: fileName,
          action: item.action || "idle",
          effect: item.effect || "auto",
          sizeBytes: result.buffer.length,
          detectedParts: result.lottie?.meta?.detectedParts ?? [],
        });
      }

      zip.addBuffer(Buffer.from(JSON.stringify({
        note: "Metadata only. Upload only .tgs files to Telegram @Stickers.",
        source: "recraft_parts_rig",
        stickers: manifestEntries,
      }, null, 2)), "manifest.json", { mtime: new Date(0) });
      zip.end();

      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="onmint_rigged_tgs_pack.zip"`,
      });
      zip.outputStream.pipe(res);
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/from-parts-rig-pack-file") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const partsSvg = String(body?.partsSvg || body?.svg || "");
      const stickers = Array.isArray(body?.stickers) ? body.stickers.slice(0, 6) : [];

      if (!partsSvg.trim()) {
        sendError(res, 400, "partsSvg is required");
        return;
      }

      if (stickers.length === 0) {
        sendError(res, 400, "At least one sticker preset is required");
        return;
      }

      const yazlMod = await import("yazl");
      const zip = new yazlMod.ZipFile();
      const manifestEntries = [];

      for (let i = 0; i < stickers.length; i += 1) {
        const item = stickers[i] && typeof stickers[i] === "object" ? stickers[i] : {};
        const result = partsSvgToTgsBuffer(partsSvg, {
          action: typeof item.action === "string" ? item.action : "idle",
          effect: typeof item.effect === "string" ? item.effect : "auto",
          durationFrames: Number(item.durationFrames) || 120,
        });
        const baseName = String(item.name || `rig_${String(i + 1).padStart(2, "0")}`).replace(/[^a-zA-Z0-9_.-]/g, "_");
        const fileName = baseName.endsWith(".tgs") ? baseName : `${baseName}.tgs`;
        zip.addBuffer(result.buffer, fileName, { mtime: new Date(0), compress: false });
        manifestEntries.push({
          file: fileName,
          action: item.action || "idle",
          effect: item.effect || "auto",
          sizeBytes: result.buffer.length,
          detectedParts: result.lottie?.meta?.detectedParts ?? [],
        });
      }

      zip.addBuffer(Buffer.from(JSON.stringify({
        note: "Metadata only. Upload only .tgs files to Telegram @Stickers.",
        source: "recraft_parts_rig",
        stickers: manifestEntries,
      }, null, 2)), "manifest.json", { mtime: new Date(0) });

      const exportInfo = await saveTgsZipExport(zip, "onmint_rigged_tgs_pack.zip");
      console.info(JSON.stringify({
        level: "info",
        event: "tgs.parts_pack_file.done",
        exportId: exportInfo.id,
        stickers: manifestEntries.length,
        zipBytes: exportInfo.sizeBytes,
        totalStickerBytes: manifestEntries.reduce((sum, item) => sum + Number(item.sizeBytes || 0), 0),
        maxStickerBytes: manifestEntries.reduce((max, item) => Math.max(max, Number(item.sizeBytes || 0)), 0),
        detectedParts: manifestEntries[0]?.detectedParts?.length ?? null,
      }));

      sendJson(res, 200, {
        ...exportInfo,
        expiresInSeconds: Math.floor(TGS_EXPORT_TTL_MS / 1000),
        stickers: manifestEntries,
      });
      return;
    }

    if (method === "POST" && pathname === "/api/tgs/parts-rig-summary") {
      const body = await readJsonBody(req);
      sendJson(res, 200, summarizePartsRig(String(body?.svg || body?.partsSvg || ""), {
        action: typeof body?.action === "string" ? body.action : "idle",
        effect: typeof body?.effect === "string" ? body.effect : "auto",
        durationFrames: Number(body?.durationFrames) || 120,
      }));
      return;
    }

    if (method === "POST" && pathname === "/api/uploads/presign") {
      if (!enforceRateLimit(req, res, "upload")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await createUploadPresign(body, sessionId));
      return;
    }

    if (method === "POST" && pathname === "/api/uploads/complete") {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, { asset: await completeUpload(body?.assetId, body, sessionId) });
      return;
    }

    const uploadContentMatch = pathname.match(/^\/api\/uploads\/([^/]+)\/content$/);
    if (method === "PUT" && uploadContentMatch) {
      const token = searchParams.get("token") || "";
      const asset = await uploadSourceAssetContent(uploadContentMatch[1], token, req, req.headers);
      sendJson(res, 200, { asset });
      return;
    }

    const uploadAssetMatch = pathname.match(/^\/api\/uploads\/([^/]+)$/);
    if (method === "GET" && uploadAssetMatch) {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, { asset: await getUploadAsset(uploadAssetMatch[1], sessionId) });
      return;
    }

    const assetContentMatch = pathname.match(/^\/api\/assets\/([^/]+)\/content$/);
    if (method === "GET" && assetContentMatch) {
      const asset = await getSourceAssetContent(assetContentMatch[1], getIncomingSessionId(req));
      res.writeHead(200, {
        "Content-Type": asset.contentType,
        "Cache-Control": asset.cacheControl,
      });
      fs.createReadStream(asset.storagePath).pipe(res);
      return;
    }

    const publicStickerRefMatch = pathname.match(/^\/api\/public\/sticker-refs\/([^/]+)$/);
    if (method === "GET" && publicStickerRefMatch) {
      const ref = await resolvePublicStickerRef(decodeURIComponent(publicStickerRefMatch[1]));
      res.writeHead(200, {
        "Content-Type": ref.contentType,
        "Cache-Control": ref.cacheControl,
      });
      fs.createReadStream(ref.storagePath).pipe(res);
      return;
    }

    const stickerAssetContentMatch = pathname.match(/^\/api\/sticker-assets\/([^/]+)\/(content|preview|lottie)$/);
    if (method === "GET" && stickerAssetContentMatch) {
      const binary = await getStickerAssetBinary(stickerAssetContentMatch[1], stickerAssetContentMatch[2], getIncomingSessionId(req));
      res.writeHead(200, {
        "Content-Type": binary.contentType,
        "Cache-Control": binary.cacheControl,
      });
      fs.createReadStream(binary.storagePath).pipe(res);
      return;
    }

    if (method === "POST" && pathname === "/api/import-jobs") {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 202, await startImportJob(body?.assetId, body?.mode, sessionId));
      return;
    }

    const importJobMatch = pathname.match(/^\/api\/import-jobs\/([^/]+)$/);
    if (method === "GET" && importJobMatch) {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await getImportJob(importJobMatch[1], sessionId));
      return;
    }

    const importJobImageMatch = pathname.match(/^\/api\/import-jobs\/([^/]+)\/items\/([^/]+)\/image$/);
    if (method === "GET" && importJobImageMatch) {
      const image = await getImportJobItemImage(importJobImageMatch[1], importJobImageMatch[2], getIncomingSessionId(req));
      res.writeHead(200, {
        "Content-Type": image.contentType,
        "Cache-Control": "private, max-age=60",
      });
      res.end(image.buffer);
      return;
    }

    if (method === "POST" && pathname === "/api/session/connect") {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, { session: await connectSession(sessionId, body) });
      return;
    }

    if (method === "POST" && pathname === "/api/session/disconnect") {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, { session: await disconnectSession(sessionId) });
      return;
    }

    if (method === "GET" && pathname === "/api/ton-connect/proof/payload") {
      if (!enforceRateLimit(req, res, "auth")) return;
      const { sessionId } = await getRequestSession(req, res);
      const ttlMs = getWalletProofPayloadTtlSeconds() * 1000;
      const challenge = await getOrCreateWalletProofChallenge(
        sessionId,
        createWalletProofPayload,
        (issuedAt) => {
          const issuedAtMs = Date.parse(String(issuedAt || ""));
          return !Number.isFinite(issuedAtMs) || Date.now() - issuedAtMs > ttlMs;
        },
      );

      sendJson(res, 200, {
        payload: challenge.payload,
        expiresAt: buildWalletProofExpiration(Date.parse(challenge.issuedAt)),
      });
      return;
    }

    if (method === "POST" && pathname === "/api/ton-connect/proof/verify") {
      if (!enforceRateLimit(req, res, "auth")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      const challenge = await getWalletProofChallenge(sessionId, body?.proof?.payload);

      if (!challenge) {
        sendError(res, 400, "Wallet proof challenge is missing");
        return;
      }

      const verification = verifyWalletProof(body, {
        expectedPayload: challenge.payload,
        payloadIssuedAt: challenge.issuedAt,
        req,
      });
      await clearWalletProofChallengeByPayload(challenge.payload);

      sendJson(res, 200, {
        session: await verifyWalletSession(sessionId, verification.wallet),
      });
      return;
    }

    if (method === "GET" && pathname === "/api/home") {
      sendJson(res, 200, await getHomeData());
      return;
    }

    if (method === "GET" && pathname === "/api/sticker-packs") {
      sendJson(res, 200, {
        items: await listStickerPacks(),
      });
      return;
    }

    if (method === "GET" && pathname === "/api/telegram/status") {
      sendJson(res, 200, await getTelegramStatus());
      return;
    }

    if (method === "POST" && pathname === "/api/telegram/auth") {
      if (!enforceRateLimit(req, res, "auth")) return;
      const body = await readJsonBody(req);
      const { sessionId, session } = await getRequestSession(req, res);
      const auth = validateTelegramInitData(body.initData);
      const initDataMaxAge = Number(process.env.TELEGRAM_INIT_DATA_MAX_AGE_SECONDS || 600);
      try {
        await registerTelegramInitDataNonce(auth.hash, auth.authDate, initDataMaxAge);
      } catch (error) {
        const isSameTelegramSession = session?.isTelegramAuthenticated
          && Number(session?.user?.telegramId) === Number(auth?.user?.id);

        if (error?.statusCode !== 401 || !isSameTelegramSession) {
          throw error;
        }
      }
      const identity = await authenticateTelegramSession(sessionId, auth);

      if (identity.sessionId !== sessionId) {
        setSessionCookie(req, res, identity.sessionId);
      }

      sendJson(res, 200, {
        auth,
        session: identity.session,
        user: identity.user,
      });
      return;
    }

    if (method === "POST" && pathname === "/api/telegram/webhook") {
      if (!isTelegramWebhookAuthorized(req)) {
        sendError(res, 401, "Telegram webhook secret is invalid");
        return;
      }

      const update = await readJsonBody(req);
      await handleTelegramUpdate(update);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === "POST" && pathname === "/api/stickers/validate") {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await validateStickerSource(body, sessionId));
      return;
    }

    if (method === "POST" && pathname === "/api/stickers/templates") {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 201, await createStickerTemplate(body, sessionId));
      return;
    }

    const stickerTemplateMatch = pathname.match(/^\/api\/stickers\/templates\/([^/]+)$/);
    if (stickerTemplateMatch) {
      const { sessionId } = await getRequestSession(req, res);

      if (method === "GET") {
        sendJson(res, 200, await getStickerTemplate(stickerTemplateMatch[1], sessionId));
        return;
      }

      if (method === "PUT") {
        const body = await readJsonBody(req);
        sendJson(res, 200, await updateStickerTemplate(stickerTemplateMatch[1], body, sessionId));
        return;
      }
    }

    const stickerTemplateAssetsMatch = pathname.match(/^\/api\/stickers\/templates\/([^/]+)\/assets$/);
    if (method === "POST" && stickerTemplateAssetsMatch) {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await attachStickerTemplateAssets(stickerTemplateAssetsMatch[1], body, sessionId));
      return;
    }

    const stickerTemplateReorderMatch = pathname.match(/^\/api\/stickers\/templates\/([^/]+)\/reorder$/);
    if (method === "POST" && stickerTemplateReorderMatch) {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await reorderStickerTemplateAssets(stickerTemplateReorderMatch[1], body?.assetIds, sessionId));
      return;
    }

    const stickerTemplatePublishMatch = pathname.match(/^\/api\/stickers\/templates\/([^/]+)\/publish$/);
    if (method === "POST" && stickerTemplatePublishMatch) {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await publishStickerTemplate(stickerTemplatePublishMatch[1], body, sessionId));
      return;
    }

    const stickerTemplateTgsGenerateMatch = pathname.match(/^\/api\/stickers\/templates\/([^/]+)\/tgs-generate$/);
    if (method === "POST" && stickerTemplateTgsGenerateMatch) {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const { sessionId, session } = await getRequestSession(req, res);

      if (!session?.isTelegramAuthenticated || !session?.user?.id) {
        sendError(res, 403, "Telegram authentication is required to generate TGS stickers");
        return;
      }

      sendJson(res, 202, await generateStickerTemplateTgsAssets(stickerTemplateTgsGenerateMatch[1], body, sessionId));
      return;
    }

    if (method === "POST" && pathname === "/api/stickers/generation-jobs") {
      if (!enforceRateLimit(req, res, "generate")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 202, await createStickerGenerationJobs(body, sessionId));
      return;
    }

    const stickerGenerationJobMatch = pathname.match(/^\/api\/stickers\/generation-jobs\/([^/]+)$/);
    if (method === "GET" && stickerGenerationJobMatch) {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await getStickerGenerationJob(stickerGenerationJobMatch[1], sessionId));
      return;
    }

    const stickerGenerationJobBinaryMatch = pathname.match(/^\/api\/sticker-generation-jobs\/([^/]+)\/(output|preview)$/);
    if (method === "GET" && stickerGenerationJobBinaryMatch) {
      const { sessionId } = await getRequestSession(req, res);
      const binary = await getStickerGenerationJobBinary(
        stickerGenerationJobBinaryMatch[1],
        stickerGenerationJobBinaryMatch[2] === "preview" ? "preview" : "output",
        sessionId,
      );
      res.writeHead(200, {
        "Content-Type": binary.contentType,
        "Cache-Control": binary.cacheControl,
      });
      fs.createReadStream(binary.storagePath).pipe(res);
      return;
    }

    const stickerAssetUpdateMatch = pathname.match(/^\/api\/sticker-assets\/([^/]+)$/);
    if (method === "PUT" && stickerAssetUpdateMatch) {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await updateStickerAsset(stickerAssetUpdateMatch[1], body, sessionId));
      return;
    }

    if (method === "GET" && pathname === "/api/collections") {
      sendJson(res, 200, {
        items: await listCollections({
          search: searchParams.get("search") || "",
          status: searchParams.get("status") || "All",
          kind: searchParams.get("kind") || "All",
        }),
      });
      return;
    }

    if (method === "POST" && pathname === "/api/collections") {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 201, await createCollection(body, sessionId));
      return;
    }

    const manageMatch = pathname.match(/^\/api\/collections\/([^/]+)\/manage$/);
    if (method === "GET" && manageMatch) {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, { collection: await getManageCollection(manageMatch[1], sessionId) });
      return;
    }

    const configMatch = pathname.match(/^\/api\/collections\/([^/]+)\/config$/);
    if (method === "PUT" && configMatch) {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, { collection: await updateCollectionConfig(configMatch[1], body, sessionId) });
      return;
    }

    const tonCollectionMetadataMatch = pathname.match(/^\/api\/collections\/([^/]+)\/ton\/metadata\/collection\.json$/);
    if (method === "GET" && tonCollectionMetadataMatch) {
      sendJson(res, 200, await getTonCollectionMetadata(tonCollectionMetadataMatch[1], getRequestPublicBaseUrl(req)));
      return;
    }

    const tonItemMetadataMatch = pathname.match(/^\/api\/collections\/([^/]+)\/ton\/metadata\/items\/([^/]+)\.json$/);
    if (method === "GET" && tonItemMetadataMatch) {
      sendJson(res, 200, await getTonCollectionItemMetadata(tonItemMetadataMatch[1], tonItemMetadataMatch[2], getRequestPublicBaseUrl(req)));
      return;
    }

    const tonDeployTransactionMatch = pathname.match(/^\/api\/collections\/([^/]+)\/ton\/deploy-transaction$/);
    if (method === "POST" && tonDeployTransactionMatch) {
      if (!enforceRateLimit(req, res, "write")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await prepareNftCollectionDeploy(tonDeployTransactionMatch[1], body, sessionId, getRequestPublicBaseUrl(req)));
      return;
    }

    const tonDeployConfirmMatch = pathname.match(/^\/api\/collections\/([^/]+)\/ton\/deploy-confirm$/);
    if (method === "POST" && tonDeployConfirmMatch) {
      if (!enforceRateLimit(req, res, "write")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await confirmNftCollectionDeploy(tonDeployConfirmMatch[1], body, sessionId));
      return;
    }

    const tonDeployRefreshMatch = pathname.match(/^\/api\/collections\/([^/]+)\/ton\/deploy-refresh$/);
    if (method === "POST" && tonDeployRefreshMatch) {
      if (!enforceRateLimit(req, res, "write")) return;
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await refreshNftCollectionDeploy(tonDeployRefreshMatch[1], sessionId));
      return;
    }

    const tonFulfillmentTransactionMatch = pathname.match(/^\/api\/collections\/([^/]+)\/ton\/fulfillment-transaction$/);
    if (method === "POST" && tonFulfillmentTransactionMatch) {
      if (!enforceRateLimit(req, res, "write")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await prepareNftItemFulfillmentTransaction(tonFulfillmentTransactionMatch[1], body, sessionId));
      return;
    }

    const tonFulfillmentConfirmMatch = pathname.match(/^\/api\/collections\/([^/]+)\/ton\/fulfillment-confirm$/);
    if (method === "POST" && tonFulfillmentConfirmMatch) {
      if (!enforceRateLimit(req, res, "write")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await confirmNftItemFulfillmentTransaction(tonFulfillmentConfirmMatch[1], body, sessionId));
      return;
    }

    const tonFulfillmentRefreshMatch = pathname.match(/^\/api\/collections\/([^/]+)\/ton\/fulfillment-refresh$/);
    if (method === "POST" && tonFulfillmentRefreshMatch) {
      if (!enforceRateLimit(req, res, "write")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await refreshNftItemFulfillment(tonFulfillmentRefreshMatch[1], body, sessionId));
      return;
    }

    const publishMatch = pathname.match(/^\/api\/collections\/([^/]+)\/publish$/);
    if (method === "POST" && publishMatch) {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 202, await publishCollectionConfig(publishMatch[1], body, sessionId));
      return;
    }

    const publishJobMatch = pathname.match(/^\/api\/publish-jobs\/([^/]+)$/);
    if (method === "GET" && publishJobMatch) {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await getPublishJob(publishJobMatch[1], sessionId));
      return;
    }

    const publishJobRetryMatch = pathname.match(/^\/api\/publish-jobs\/([^/]+)\/retry$/);
    if (method === "POST" && publishJobRetryMatch) {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 202, await retryPublishJob(publishJobRetryMatch[1], sessionId));
      return;
    }

    const publishJobCancelMatch = pathname.match(/^\/api\/publish-jobs\/([^/]+)\/cancel$/);
    if (method === "POST" && publishJobCancelMatch) {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await cancelPublishJob(publishJobCancelMatch[1], sessionId));
      return;
    }

    const allowlistMatch = pathname.match(/^\/api\/collections\/([^/]+)\/allowlist$/);
    if (method === "PUT" && allowlistMatch) {
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, {
        allowlist: await replaceAllowlist(allowlistMatch[1], Array.isArray(body.entries) ? body.entries : [], sessionId),
      });
      return;
    }

    const mintMatch = pathname.match(/^\/api\/collections\/([^/]+)\/mint$/);
    if (method === "POST" && mintMatch) {
      if (!enforceRateLimit(req, res, "write")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await mintCollection(mintMatch[1], body?.quantity, sessionId));
      return;
    }

    const mintTransactionMatch = pathname.match(/^\/api\/collections\/([^/]+)\/mint-transaction$/);
    if (method === "POST" && mintTransactionMatch) {
      if (!enforceRateLimit(req, res, "write")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await prepareMintTransaction(mintTransactionMatch[1], body?.quantity, sessionId));
      return;
    }

    const mintConfirmMatch = pathname.match(/^\/api\/collections\/([^/]+)\/mint-confirm$/);
    if (method === "POST" && mintConfirmMatch) {
      if (!enforceRateLimit(req, res, "write")) return;
      const body = await readJsonBody(req);
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await confirmMintTransaction(mintConfirmMatch[1], body, sessionId));
      return;
    }

    const stickerClaimMatch = pathname.match(/^\/api\/collections\/([^/]+)\/claim-sticker-pack$/);
    if (method === "POST" && stickerClaimMatch) {
      if (!enforceRateLimit(req, res, "claim")) return;
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await claimStickerPack(stickerClaimMatch[1], sessionId));
      return;
    }

    const collectionMatch = pathname.match(/^\/api\/collections\/([^/]+)$/);
    if (method === "GET" && collectionMatch) {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, { collection: await getCollection(collectionMatch[1], sessionId) });
      return;
    }

    const collectionImageMatch = pathname.match(/^\/api\/collections\/([^/]+)\/items\/([^/]+)\/image$/);
    if (method === "GET" && collectionImageMatch) {
      const image = await getCollectionItemImage(collectionImageMatch[1], collectionImageMatch[2], getIncomingSessionId(req));
      res.writeHead(200, {
        "Content-Type": image.contentType,
        "Cache-Control": "public, max-age=300",
      });
      res.end(image.buffer);
      return;
    }

    const stickerClaimStatusMatch = pathname.match(/^\/api\/sticker-claims\/([^/]+)$/);
    if (method === "GET" && stickerClaimStatusMatch) {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await getStickerClaim(stickerClaimStatusMatch[1], sessionId));
      return;
    }

    if (method === "GET" && pathname === "/api/dashboard") {
      const { sessionId } = await getRequestSession(req, res);
      sendJson(res, 200, await getDashboardData(sessionId));
      return;
    }

    if (pathname.startsWith("/api/")) {
      sendError(res, 404, "API route not found");
      return;
    }

    if (await serveFrontend(req, res, pathname)) {
      return;
    }

    sendError(res, 404, "Route not found");
  } catch (error) {
    handleError(req, res, error);
  }
});

try {
  await initializeStore();
  await startBackgroundWorkers();

  server.listen(port, host, () => {
    console.log(`Backend listening on http://${host}:${port}`);
  });
} catch (error) {
  console.error("Failed to initialize persistent store", error);
  process.exit(1);
}
