import crypto from "node:crypto";

function createError(message, statusCode = 500) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function getMainMiniAppLink(botUsername) {
  if (!botUsername) {
    return null;
  }

  return `https://t.me/${botUsername}?startapp`;
}

export function getTelegramConfig() {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const miniAppUrl = (process.env.TELEGRAM_MINI_APP_URL || "").trim() || null;
  const menuButtonText = (process.env.TELEGRAM_MENU_BUTTON_TEXT || "").trim() || "Open App";
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || "").trim() || null;
  const initDataMaxAgeSeconds = Number(process.env.TELEGRAM_INIT_DATA_MAX_AGE_SECONDS || 86400);
  const shouldSetWebhook = String(process.env.TELEGRAM_SET_WEBHOOK || "").toLowerCase() === "true";
  const webhookUrl = miniAppUrl ? `${miniAppUrl.replace(/\/+$/, "")}/api/telegram/webhook` : null;

  return {
    botToken,
    miniAppUrl,
    menuButtonText,
    webhookSecret,
    initDataMaxAgeSeconds,
    shouldSetWebhook,
    webhookUrl,
    hasToken: Boolean(botToken),
  };
}

function timingSafeEqualStrings(left, right) {
  const leftBuffer = Buffer.from(String(left ?? ""), "utf8");
  const rightBuffer = Buffer.from(String(right ?? ""), "utf8");
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

export function isTelegramWebhookAuthorized(req) {
  const { webhookSecret } = getTelegramConfig();

  if (!webhookSecret) {
    return false;
  }

  const receivedSecret = req?.headers?.["x-telegram-bot-api-secret-token"];
  return typeof receivedSecret === "string" && timingSafeEqualStrings(receivedSecret, webhookSecret);
}

function getRequiredBotToken() {
  const { botToken } = getTelegramConfig();

  if (!botToken) {
    throw createError("Telegram bot token is not configured", 500);
  }

  return botToken;
}

function buildTelegramApiUrl(methodName) {
  return `https://api.telegram.org/bot${getRequiredBotToken()}/${methodName}`;
}

async function telegramApi(methodName, payload) {
  const response = await fetch(buildTelegramApiUrl(methodName), {
    method: payload ? "POST" : "GET",
    headers: payload ? { "Content-Type": "application/json; charset=utf-8" } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
  });

  const data = await response.json();

  if (!response.ok || !data.ok) {
    throw createError(data?.description || `Telegram API ${methodName} failed`, response.status || 502);
  }

  return data.result;
}

function parseComplexValue(value) {
  if (!value) {
    return null;
  }

  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export function validateTelegramInitData(initData) {
  if (typeof initData !== "string" || !initData.trim()) {
    throw createError("Telegram initData is required", 400);
  }

  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");

  if (!receivedHash) {
    throw createError("Telegram initData hash is missing", 400);
  }

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== "hash")
    .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(getRequiredBotToken()).digest();
  const expectedHash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");

  const receivedBuffer = Buffer.from(receivedHash, "hex");
  const expectedBuffer = Buffer.from(expectedHash, "hex");

  if (receivedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(receivedBuffer, expectedBuffer)) {
    throw createError("Telegram initData signature is invalid", 401);
  }

  const authDate = Number(params.get("auth_date") || 0);
  const { initDataMaxAgeSeconds } = getTelegramConfig();

  if (!authDate) {
    throw createError("Telegram auth_date is missing", 400);
  }

  if (Math.floor(Date.now() / 1000) - authDate > initDataMaxAgeSeconds) {
    throw createError("Telegram initData is expired", 401);
  }

  return {
    authDate,
    hash: receivedHash,
    queryId: params.get("query_id"),
    chatType: params.get("chat_type"),
    chatInstance: params.get("chat_instance"),
    startParam: params.get("start_param"),
    user: parseComplexValue(params.get("user")),
    receiver: parseComplexValue(params.get("receiver")),
    chat: parseComplexValue(params.get("chat")),
  };
}

export async function getTelegramStatus() {
  const config = getTelegramConfig();
  const status = {
    configured: false,
    hasToken: config.hasToken,
    miniAppUrl: config.miniAppUrl,
    mainMiniAppLink: null,
    menuButtonText: config.menuButtonText,
    webhookUrl: config.webhookUrl,
    bot: null,
    error: null,
  };

  if (!config.hasToken) {
    return status;
  }

  try {
    const bot = await telegramApi("getMe");

    status.bot = {
      id: bot.id,
      username: bot.username ?? null,
      firstName: bot.first_name,
      canJoinGroups: Boolean(bot.can_join_groups),
      supportsInlineQueries: Boolean(bot.supports_inline_queries),
    };
    status.mainMiniAppLink = getMainMiniAppLink(bot.username);
    status.configured = Boolean(config.miniAppUrl);
  } catch (error) {
    status.error = error instanceof Error ? error.message : "Failed to fetch Telegram bot status";
  }

  return status;
}

export async function setupTelegramMiniApp() {
  const config = getTelegramConfig();

  if (!config.hasToken) {
    throw createError("Telegram bot token is missing", 500);
  }

  if (!config.miniAppUrl) {
    throw createError("Telegram Mini App URL is missing", 500);
  }

  const bot = await telegramApi("getMe");
  const mainMiniAppLink = getMainMiniAppLink(bot.username);
  const menuButtonUrl = config.miniAppUrl;

  await telegramApi("setMyCommands", {
    commands: [
      { command: "start", description: "Open the mini app" },
      { command: "app", description: "Show the mini app button" },
      { command: "help", description: "Show the help message" },
      { command: "claim", description: "Claim your Telegram sticker pack" },
    ],
  });
  await telegramApi("setChatMenuButton", {
    menu_button: {
      type: "web_app",
      text: config.menuButtonText,
      web_app: {
        url: menuButtonUrl,
      },
    },
  });

  let webhookConfigured = false;

  if (config.shouldSetWebhook && config.webhookUrl) {
    await telegramApi("setWebhook", {
      url: config.webhookUrl,
      secret_token: config.webhookSecret,
      allowed_updates: ["message"],
      drop_pending_updates: false,
    });
    webhookConfigured = true;
  }

  return {
    bot: {
      id: bot.id,
      username: bot.username ?? null,
      firstName: bot.first_name,
    },
    miniAppUrl: config.miniAppUrl,
    mainMiniAppLink,
    menuButtonUrl,
    menuButtonText: config.menuButtonText,
    webhookConfigured,
    webhookUrl: config.webhookUrl,
  };
}

export async function handleTelegramUpdate(update) {
  const { miniAppUrl, menuButtonText } = getTelegramConfig();

  if (!update?.message?.chat?.id) {
    return { handled: false };
  }

  const chatId = update.message.chat.id;
  const text = String(update.message.text || "");
  const firstName = update.message.from?.first_name || "there";
  const startParam = text.startsWith("/start") ? text.replace(/^\/start\s*/i, "").trim() : "";
  const claimTokenMatch = startParam.match(/^claim_([a-zA-Z0-9_-]+)$/);

  if (claimTokenMatch && update.message.from?.id) {
    try {
      const { claimStickerPackByStartToken } = await import("../data/store.mjs");
      const claim = await claimStickerPackByStartToken(claimTokenMatch[1], String(update.message.from.id));
      const addUrl = claim?.telegramAddUrl;
      await telegramApi("sendMessage", {
        chat_id: chatId,
        text: addUrl
          ? `Your OnMint sticker pack is ready.\n${addUrl}`
          : "Your OnMint sticker pack claim is being prepared. Open the Mini App again in a moment.",
        ...(addUrl
          ? {
              reply_markup: {
                inline_keyboard: [[{ text: "Open Sticker Pack", url: addUrl }]],
              },
            }
          : {}),
      });
    } catch (error) {
      await telegramApi("sendMessage", {
        chat_id: chatId,
        text: error instanceof Error
          ? `Sticker claim failed: ${error.message}`
          : "Sticker claim failed. Try again from the Mini App.",
      });
    }

    return { handled: true };
  }

  if (text.startsWith("/start") || text.startsWith("/app")) {
    if (!miniAppUrl) {
      return { handled: false };
    }

    await telegramApi("sendMessage", {
      chat_id: chatId,
      text: `Hi, ${firstName}. Tap the button below to open OnMint.`,
      reply_markup: {
        inline_keyboard: [[{ text: menuButtonText, web_app: { url: miniAppUrl } }]],
      },
    });

    return { handled: true };
  }

  if (text.startsWith("/help")) {
    await telegramApi("sendMessage", {
      chat_id: chatId,
      text: `Use /start to open OnMint, or open a claim link from the Mini App to receive your sticker pack.`,
    });

    return { handled: true };
  }

  if (text.startsWith("/claim")) {
    await telegramApi("sendMessage", {
      chat_id: chatId,
      text: "Open your claim link from OnMint after minting a sticker pack collectible.",
    });

    return { handled: true };
  }

  return { handled: false };
}
