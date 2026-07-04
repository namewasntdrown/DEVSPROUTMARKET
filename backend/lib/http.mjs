const BASE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
};

const CORS_ALLOWED_HEADERS = "Content-Type";
const CORS_ALLOWED_METHODS = "GET,POST,PUT,PATCH,DELETE,OPTIONS";
const CORS_MAX_AGE_SECONDS = 600;

let cachedAllowedOriginsSource = null;
let cachedAllowedOrigins = new Set();

function loadAllowedOrigins() {
  const raw = String(process.env.ALLOWED_ORIGINS || "").trim();

  if (raw === cachedAllowedOriginsSource) {
    return cachedAllowedOrigins;
  }

  cachedAllowedOriginsSource = raw;
  cachedAllowedOrigins = new Set(
    raw
      .split(",")
      .map((entry) => entry.trim().replace(/\/+$/, "").toLowerCase())
      .filter((entry) => entry.length > 0),
  );

  return cachedAllowedOrigins;
}

function isOriginAllowed(origin) {
  if (!origin) {
    return false;
  }

  const normalized = String(origin).trim().replace(/\/+$/, "").toLowerCase();
  return loadAllowedOrigins().has(normalized);
}

export function applyCorsHeaders(req, res) {
  const origin = req?.headers?.origin;

  if (!origin || !isOriginAllowed(origin)) {
    return false;
  }

  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Headers", CORS_ALLOWED_HEADERS);
  res.setHeader("Access-Control-Allow-Methods", CORS_ALLOWED_METHODS);
  res.setHeader("Access-Control-Max-Age", String(CORS_MAX_AGE_SECONDS));

  return true;
}

export function sendJson(res, statusCode, payload, headers = {}) {
  res.writeHead(statusCode, { ...BASE_HEADERS, ...headers });
  res.end(JSON.stringify(payload));
}

export function sendNoContent(res, headers = {}) {
  res.writeHead(204, { ...headers });
  res.end();
}

export function sendError(res, statusCode, message) {
  sendJson(res, statusCode, {
    error: {
      message,
      statusCode,
    },
  });
}

export async function readJsonBody(req) {
  const chunks = [];

  for await (const chunk of req) {
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  const rawBody = Buffer.concat(chunks).toString("utf8");

  try {
    return JSON.parse(rawBody);
  } catch {
    const error = new Error("Invalid JSON body");
    error.statusCode = 400;
    throw error;
  }
}

export function parseCookies(req) {
  const cookieHeader = req.headers.cookie;

  if (!cookieHeader) {
    return {};
  }

  return cookieHeader.split(";").reduce((cookies, cookiePart) => {
    const separatorIndex = cookiePart.indexOf("=");

    if (separatorIndex === -1) {
      return cookies;
    }

    const key = cookiePart.slice(0, separatorIndex).trim();
    const value = cookiePart.slice(separatorIndex + 1).trim();

    if (!key) {
      return cookies;
    }

    cookies[key] = decodeURIComponent(value);
    return cookies;
  }, {});
}

export function serializeCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];

  if (options.maxAge !== undefined) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  }

  if (options.path) {
    parts.push(`Path=${options.path}`);
  }

  if (options.httpOnly) {
    parts.push("HttpOnly");
  }

  if (options.sameSite) {
    parts.push(`SameSite=${options.sameSite}`);
  }

  if (options.secure) {
    parts.push("Secure");
  }

  return parts.join("; ");
}

export function appendSetCookie(res, cookie) {
  const existing = res.getHeader("Set-Cookie");

  if (!existing) {
    res.setHeader("Set-Cookie", cookie);
    return;
  }

  const values = Array.isArray(existing) ? existing : [existing];
  res.setHeader("Set-Cookie", [...values, cookie]);
}

// Simple in-memory token-bucket rate limiter keyed by (bucketName, subject).
// Suitable for a single-node deployment. Will need Redis when we scale out.
const rateLimitBuckets = new Map();

export const RATE_LIMIT_BUCKETS = {
  auth: { capacity: 5, refillPerSec: 5 / 60 },
  generate: { capacity: 10, refillPerSec: 10 / 3600 },
  claim: { capacity: 5, refillPerSec: 5 / 60 },
  upload: { capacity: 30, refillPerSec: 30 / 60 },
  write: { capacity: 60, refillPerSec: 60 / 60 },
};

function getRateLimitSubject(req) {
  const forwardedFor = req.headers["x-forwarded-for"];

  if (typeof forwardedFor === "string" && forwardedFor.length > 0) {
    return forwardedFor.split(",")[0].trim();
  }

  return (
    req.socket?.remoteAddress ??
    req.connection?.remoteAddress ??
    "unknown"
  );
}

function consumeRateLimitToken(bucketName, subject) {
  const config = RATE_LIMIT_BUCKETS[bucketName];

  if (!config) {
    return { allowed: true, retryAfterSec: 0, remaining: Infinity };
  }

  const key = `${bucketName}:${subject}`;
  const now = Date.now();
  const entry = rateLimitBuckets.get(key) ?? { tokens: config.capacity, lastRefillMs: now };

  const elapsedSec = (now - entry.lastRefillMs) / 1000;
  const refilled = Math.min(config.capacity, entry.tokens + elapsedSec * config.refillPerSec);

  if (refilled < 1) {
    const needed = 1 - refilled;
    const retryAfterSec = Math.max(1, Math.ceil(needed / config.refillPerSec));
    rateLimitBuckets.set(key, { tokens: refilled, lastRefillMs: now });
    return { allowed: false, retryAfterSec, remaining: 0 };
  }

  const nextTokens = refilled - 1;
  rateLimitBuckets.set(key, { tokens: nextTokens, lastRefillMs: now });
  return { allowed: true, retryAfterSec: 0, remaining: Math.floor(nextTokens) };
}

export function enforceRateLimit(req, res, bucketName, subjectOverride = null) {
  const subject = subjectOverride ?? getRateLimitSubject(req);
  const result = consumeRateLimitToken(bucketName, subject);

  if (!result.allowed) {
    res.setHeader("Retry-After", String(result.retryAfterSec));
    sendError(res, 429, "Rate limit exceeded. Retry later.");
    return false;
  }

  return true;
}

export function resetRateLimitBucketsForTests() {
  rateLimitBuckets.clear();
}
