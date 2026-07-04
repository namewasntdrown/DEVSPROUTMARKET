import crypto from "node:crypto";

const DEFAULT_TTL_SECONDS = 1800;

function getSecret() {
  const secret = String(process.env.PUBLIC_REF_TOKEN_SECRET || "").trim();

  if (!secret) {
    const error = new Error("PUBLIC_REF_TOKEN_SECRET is not configured");
    error.statusCode = 500;
    throw error;
  }

  return secret;
}

function toBase64Url(buffer) {
  return Buffer.from(buffer).toString("base64url");
}

function computeSignature(payload) {
  return crypto.createHmac("sha256", getSecret()).update(payload).digest("base64url");
}

function timingSafeEqualBase64Url(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }

  try {
    return crypto.timingSafeEqual(Buffer.from(a, "base64url"), Buffer.from(b, "base64url"));
  } catch {
    return false;
  }
}

// Produces a self-contained signed token of shape "<assetId>.<exp>.<sig>"
// where <assetId> and <exp> are URL-safe and <sig> is HMAC-SHA256 base64url
// over "<assetId>.<exp>".
export function signPublicAssetToken(assetId, ttlSeconds = DEFAULT_TTL_SECONDS) {
  const normalized = String(assetId ?? "").trim();

  if (!normalized) {
    const error = new Error("assetId is required");
    error.statusCode = 400;
    throw error;
  }

  const exp = Math.floor(Date.now() / 1000) + Math.max(60, Number(ttlSeconds) || DEFAULT_TTL_SECONDS);
  const encodedAssetId = toBase64Url(normalized);
  const payload = `${encodedAssetId}.${exp}`;
  const signature = computeSignature(payload);

  return `${payload}.${signature}`;
}

export function verifyPublicAssetToken(token) {
  const parts = String(token ?? "").split(".");

  if (parts.length !== 3) {
    return null;
  }

  const [encodedAssetId, expStr, signature] = parts;
  const exp = Number(expStr);

  if (!Number.isFinite(exp) || exp <= 0) {
    return null;
  }

  const expectedSignature = computeSignature(`${encodedAssetId}.${expStr}`);

  if (!timingSafeEqualBase64Url(signature, expectedSignature)) {
    return null;
  }

  if (Math.floor(Date.now() / 1000) > exp) {
    return { expired: true, assetId: null, expiresAt: exp };
  }

  let assetId;

  try {
    assetId = Buffer.from(encodedAssetId, "base64url").toString("utf8");
  } catch {
    return null;
  }

  if (!assetId) {
    return null;
  }

  return { expired: false, assetId, expiresAt: exp };
}
