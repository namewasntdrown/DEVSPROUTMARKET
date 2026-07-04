import fs from "node:fs";
import { getTelegramConfig } from "./telegram.mjs";

function createTelegramStickerError(message, statusCode = 500) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

let cachedBotIdentity = null;

function buildApiUrl(methodName) {
  const { botToken } = getTelegramConfig();

  if (!botToken) {
    throw createTelegramStickerError("Telegram bot token is not configured", 500);
  }

  return `https://api.telegram.org/bot${botToken}/${methodName}`;
}

const TELEGRAM_FETCH_TIMEOUT_MS = 20_000;
const TELEGRAM_MAX_RETRIES = 3;
const TELEGRAM_RETRY_BASE_DELAY_MS = 500;

function shouldRetryStatus(statusCode) {
  // 429 Too Many Requests and 5xx Gateway/Server issues are safe to retry.
  return statusCode === 429 || (statusCode >= 500 && statusCode <= 599);
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetries(url, init, { methodName }) {
  let lastError = null;

  for (let attempt = 0; attempt < TELEGRAM_MAX_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TELEGRAM_FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      const data = await response.json().catch(() => ({}));

      if (response.ok && data.ok) {
        return data.result;
      }

      const error = createTelegramStickerError(
        data?.description || `Telegram API ${methodName} failed`,
        response.status || 502,
      );
      error.retryable = shouldRetryStatus(response.status);

      if (!error.retryable || attempt === TELEGRAM_MAX_RETRIES - 1) {
        throw error;
      }

      lastError = error;
    } catch (error) {
      const normalized = error instanceof Error ? error : new Error(String(error));
      const isAbort = normalized.name === "AbortError";
      normalized.retryable = isAbort || normalized.retryable === true || !normalized.statusCode;

      if (!normalized.retryable || attempt === TELEGRAM_MAX_RETRIES - 1) {
        if (!normalized.statusCode) {
          normalized.statusCode = isAbort ? 504 : 502;
        }
        throw normalized;
      }

      lastError = normalized;
    } finally {
      clearTimeout(timer);
    }

    await sleep(TELEGRAM_RETRY_BASE_DELAY_MS * 2 ** attempt);
  }

  throw lastError ?? createTelegramStickerError(`Telegram API ${methodName} exhausted retries`, 502);
}

async function telegramJson(methodName, payload) {
  return fetchWithRetries(
    buildApiUrl(methodName),
    {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(payload),
    },
    { methodName },
  );
}

async function telegramMultipart(methodName, fields) {
  const formData = new FormData();

  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) {
      continue;
    }

    formData.append(key, value);
  }

  return fetchWithRetries(
    buildApiUrl(methodName),
    {
      method: "POST",
      body: formData,
    },
    { methodName },
  );
}

function normalizeShortSegment(value, fallback = "pack") {
  const normalized = String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  return normalized || fallback;
}

function truncateWithSuffix(base, suffix, maxLength = 64) {
  const normalizedSuffix = String(suffix ?? "");

  if (base.length + normalizedSuffix.length <= maxLength) {
    return `${base}${normalizedSuffix}`;
  }

  const truncatedBase = base.slice(0, Math.max(1, maxLength - normalizedSuffix.length));
  return `${truncatedBase}${normalizedSuffix}`;
}

function sanitizeStickerSetTitle(value) {
  const trimmed = String(value ?? "").replace(/\s+/g, " ").trim();
  return trimmed.slice(0, 64) || "OnMint Sticker Pack";
}

export function getTelegramStickerClaimMode() {
  const explicitMode = String(process.env.TELEGRAM_STICKER_CLAIM_MODE || "").trim().toLowerCase();

  if (explicitMode === "mock" || explicitMode === "live") {
    return explicitMode;
  }

  return getTelegramConfig().hasToken ? "live" : "mock";
}

export async function getTelegramBotIdentity() {
  if (cachedBotIdentity) {
    return cachedBotIdentity;
  }

  if (getTelegramStickerClaimMode() === "mock") {
    cachedBotIdentity = {
      username: String(process.env.BOT_USERNAME || "onmintbot").trim() || "onmintbot",
      id: null,
      mock: true,
    };
    return cachedBotIdentity;
  }

  const bot = await telegramJson("getMe", {});
  cachedBotIdentity = {
    username: String(bot?.username ?? process.env.BOT_USERNAME ?? "onmintbot").trim() || "onmintbot",
    id: bot?.id ?? null,
    mock: false,
  };
  return cachedBotIdentity;
}

export async function buildClaimBotStartUrl(claimToken) {
  const bot = await getTelegramBotIdentity();
  return `https://t.me/${bot.username}?start=claim_${encodeURIComponent(String(claimToken))}`;
}

function buildStickerInput(format, fileId, emojiList, keywords) {
  return {
    sticker: fileId,
    format: format === "tgs" ? "animated" : "video",
    emoji_list: emojiList.slice(0, 20),
    ...(keywords.length > 0 ? { keywords: keywords.slice(0, 20) } : {}),
  };
}

async function uploadStickerFile(telegramUserId, sticker) {
  const buffer = await fs.promises.readFile(sticker.filePath);
  const blob = new Blob([buffer], {
    type: sticker.format === "tgs" ? "application/gzip" : "video/webm",
  });

  return telegramMultipart("uploadStickerFile", {
    user_id: String(telegramUserId),
    sticker_format: sticker.format === "tgs" ? "animated" : "video",
    sticker: blob,
  });
}

function createShortNameCandidates(collectionSlug, claimId, botUsername) {
  const suffix = `_by_${botUsername.toLowerCase()}`;
  const baseSlug = normalizeShortSegment(collectionSlug, "onmint_pack");
  const shortClaimId = normalizeShortSegment(claimId, "claim").slice(0, 10);

  return [
    truncateWithSuffix(`${baseSlug}_${shortClaimId}`, suffix),
    truncateWithSuffix(`onmint_${baseSlug}_${shortClaimId}`, suffix),
    truncateWithSuffix(`onmint_pack_${shortClaimId}`, suffix),
  ].map((candidate) => {
    let normalized = candidate.replace(/_+/g, "_");

    if (!/^[a-z]/.test(normalized)) {
      normalized = `o${normalized}`;
    }

    return normalized;
  });
}

export async function createUserOwnedStickerSet(input) {
  const bot = await getTelegramBotIdentity();
  const mode = getTelegramStickerClaimMode();
  const title = sanitizeStickerSetTitle(input.title);
  const shortNameCandidates = createShortNameCandidates(input.collectionSlug, input.claimId, bot.username);

  if (mode === "mock") {
    const stickerSetName = shortNameCandidates[0];
    return {
      mode: "mock",
      stickerSetName,
      stickerSetTitle: title,
      addUrl: `https://t.me/addstickers/${stickerSetName}`,
      botUsername: bot.username,
    };
  }

  if (!Array.isArray(input.stickers) || input.stickers.length === 0) {
    throw createTelegramStickerError("Sticker pack template does not contain valid sticker assets", 422);
  }

  const preparedStickers = [];

  for (const sticker of input.stickers) {
    const uploadedFile = await uploadStickerFile(input.telegramUserId, sticker);
    const fileId = String(uploadedFile?.file_id ?? uploadedFile?.fileId ?? "").trim();

    if (!fileId) {
      throw createTelegramStickerError("Telegram uploadStickerFile did not return a reusable file_id", 502);
    }

    preparedStickers.push(buildStickerInput(sticker.format, fileId, sticker.emojiList, sticker.keywords));
  }

  for (const stickerSetName of shortNameCandidates) {
    try {
      await telegramJson("createNewStickerSet", {
        user_id: Number(input.telegramUserId),
        name: stickerSetName,
        title,
        sticker_type: "regular",
        stickers: preparedStickers.slice(0, 50),
      });

      for (const sticker of preparedStickers.slice(50)) {
        await telegramJson("addStickerToSet", {
          user_id: Number(input.telegramUserId),
          name: stickerSetName,
          sticker,
        });
      }

      return {
        mode: "live",
        stickerSetName,
        stickerSetTitle: title,
        addUrl: `https://t.me/addstickers/${stickerSetName}`,
        botUsername: bot.username,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Telegram sticker set creation failed";

      if (/occupied|taken|invalid sticker set name|SHORTNAME/i.test(message)) {
        continue;
      }

      throw error;
    }
  }

  throw createTelegramStickerError("Telegram short name is unavailable for this claim", 409);
}
