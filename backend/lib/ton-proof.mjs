import crypto from "node:crypto";
import nacl from "tweetnacl";
import { Address, Cell, contractAddress, loadStateInit } from "@ton/core";

const TON_PROOF_PREFIX = "ton-proof-item-v2/";
const TON_CONNECT_PREFIX = "ton-connect";
const DEFAULT_ALLOWED_DOMAINS = ["onmint.app", "localhost:5173", "127.0.0.1:5173"];
const DEFAULT_TTL_SECONDS = 15 * 60;
const MAX_CLOCK_SKEW_SECONDS = 30;

const walletLayouts = new Map([
  ["a0cfc2c48aee16a271f2cfc0b7382d81756cecb1017d077faaab3bb602f6868c", { skipBits: 32 }],
  ["d4902fcc9fad74698fa8e353220a68da0dcf72e32bcb2eb9ee04217c17d3062c", { skipBits: 32 }],
  ["587cc789eff1c84f46ec3797e45fc809a14ff5ae24f1e0c7a6a99cc9dc9061ff", { skipBits: 32 }],
  ["5c9a5e68c108e18721a07c42f9956bfb39ad77ec6d624b60c576ec88eee65329", { skipBits: 32 }],
  ["fe9530d3243853083ef2ef0b4c2908c0abf6fa1c31ea243aacaa5bf8c7d753f1", { skipBits: 32 }],
  ["b61041a58a7980b946e8fb9e198e3c904d24799ffa36574ea4251c41a566f581", { skipBits: 64 }],
  ["84dafa449f98a6987789ba232358072bc0f76dc4524002a5d0918b9a75d2d599", { skipBits: 64 }],
  ["64dd54805522c5be8a9db59cea0105ccf0d08786ca79beb8cb79e880a8d7322d", { skipBits: 64 }],
  ["feb5ff6820e2ff0d9483e7e0d62c817d846789fb4ae580c878866d959dabd5c0", { skipBits: 64 }],
  ["20834b7b72b112147e1b2fb457b84e74d1a30f04f737d4f62a668e9552d2b72f", { skipBits: 65 }],
]);

function createError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function sha256(data) {
  return crypto.createHash("sha256").update(data).digest();
}

function normalizeString(value) {
  return String(value ?? "").trim();
}

function getAllowedDomains(req) {
  const configured = String(process.env.TON_PROOF_ALLOWED_DOMAINS || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const forwardedHost = String(req?.headers?.["x-forwarded-host"] ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const requestHost = normalizeString(req?.headers?.host).toLowerCase();

  return new Set([
    ...DEFAULT_ALLOWED_DOMAINS,
    ...configured,
    ...forwardedHost,
    ...(requestHost ? [requestHost] : []),
  ]);
}

function getPayloadTtlSeconds() {
  const ttl = Number(process.env.TON_PROOF_PAYLOAD_TTL_SECONDS || DEFAULT_TTL_SECONDS);
  return Number.isFinite(ttl) && ttl > 0 ? ttl : DEFAULT_TTL_SECONDS;
}

function toSafeHex(buffer) {
  return Buffer.from(buffer).toString("hex");
}

function extractPublicKeyFromStateInit(stateInit) {
  if (!stateInit.code || !stateInit.data) {
    return null;
  }

  const codeHash = stateInit.code.hash().toString("hex").toLowerCase();
  const layout = walletLayouts.get(codeHash);

  if (!layout) {
    return null;
  }

  const slice = stateInit.data.beginParse();
  slice.skip(layout.skipBits);
  return slice.loadBuffer(32);
}

function ensureBufferSignature(signature) {
  try {
    return Buffer.from(signature, "base64");
  } catch {
    throw createError("Wallet proof signature is invalid", 400);
  }
}

function normalizeWalletProofRequest(payload) {
  if (!payload || typeof payload !== "object") {
    throw createError("Wallet proof payload is required", 400);
  }

  const wallet = payload.wallet;
  const proof = payload.proof;

  if (!wallet || typeof wallet !== "object") {
    throw createError("Wallet data is required", 400);
  }

  if (!proof || typeof proof !== "object") {
    throw createError("Wallet proof data is required", 400);
  }

  const walletAddressRaw = normalizeString(wallet.walletAddressRaw || wallet.addressRaw || wallet.address);
  const walletStateInit = normalizeString(wallet.walletStateInit);
  const walletPublicKey = normalizeString(wallet.walletPublicKey || wallet.publicKey).toLowerCase() || null;
  const walletChain = normalizeString(wallet.walletChain || wallet.network) || null;
  const walletName = normalizeString(wallet.walletName) || "TON Wallet";
  const walletAppName = normalizeString(wallet.walletAppName) || null;
  const walletAddress = normalizeString(wallet.walletAddress) || null;

  if (!walletAddressRaw) {
    throw createError("Wallet raw address is required", 400);
  }

  if (!walletStateInit) {
    throw createError("Wallet state init is required", 400);
  }

  const proofDomainValue = normalizeString(proof.domain?.value).toLowerCase();
  const proofPayload = normalizeString(proof.payload);
  const signature = ensureBufferSignature(proof.signature);
  const timestamp = Number(proof.timestamp);
  const lengthBytes = Number(proof.domain?.lengthBytes);

  if (!proofDomainValue) {
    throw createError("Wallet proof domain is required", 400);
  }

  if (!proofPayload) {
    throw createError("Wallet proof payload is required", 400);
  }

  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    throw createError("Wallet proof timestamp is invalid", 400);
  }

  if (!Number.isFinite(lengthBytes) || lengthBytes <= 0) {
    throw createError("Wallet proof domain length is invalid", 400);
  }

  return {
    wallet: {
      walletName,
      walletAppName,
      walletAddress,
      walletAddressRaw,
      walletChain,
      walletStateInit,
      walletPublicKey,
    },
    proof: {
      timestamp,
      domain: {
        value: proofDomainValue,
        lengthBytes,
      },
      payload: proofPayload,
      signature,
    },
  };
}

export function createWalletProofPayload() {
  return crypto.randomBytes(32).toString("hex");
}

export function buildWalletProofExpiration(issuedAtMs = Date.now()) {
  return new Date(issuedAtMs + getPayloadTtlSeconds() * 1000).toISOString();
}

export function getWalletProofPayloadTtlSeconds() {
  return getPayloadTtlSeconds();
}

export function verifyWalletProof(payload, { expectedPayload, payloadIssuedAt, req } = {}) {
  const normalized = normalizeWalletProofRequest(payload);
  const allowedDomains = getAllowedDomains(req);
  const ttlSeconds = getPayloadTtlSeconds();
  const payloadIssuedAtMs = Date.parse(String(payloadIssuedAt || ""));

  if (!expectedPayload) {
    throw createError("Wallet proof challenge is missing", 400);
  }

  if (!Number.isFinite(payloadIssuedAtMs)) {
    throw createError("Wallet proof challenge timestamp is missing", 400);
  }

  if (normalized.proof.payload !== expectedPayload) {
    throw createError("Wallet proof payload mismatch", 401);
  }

  if (!allowedDomains.has(normalized.proof.domain.value)) {
    throw createError("Wallet proof domain is not allowed", 401);
  }

  const domainBytes = Buffer.byteLength(normalized.proof.domain.value, "utf8");
  if (domainBytes !== normalized.proof.domain.lengthBytes) {
    throw createError("Wallet proof domain length mismatch", 401);
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const issuedAtSeconds = Math.floor(payloadIssuedAtMs / 1000);

  if (normalized.proof.timestamp < issuedAtSeconds - MAX_CLOCK_SKEW_SECONDS) {
    throw createError("Wallet proof was signed before the challenge was issued", 401);
  }

  if (normalized.proof.timestamp > nowSeconds + MAX_CLOCK_SKEW_SECONDS) {
    throw createError("Wallet proof timestamp is in the future", 401);
  }

  if (nowSeconds - normalized.proof.timestamp > ttlSeconds) {
    throw createError("Wallet proof is expired", 401);
  }

  if (nowSeconds - issuedAtSeconds > ttlSeconds) {
    throw createError("Wallet proof challenge is expired", 401);
  }

  const stateInit = loadStateInit(Cell.fromBase64(normalized.wallet.walletStateInit).beginParse());
  const publicKey = extractPublicKeyFromStateInit(stateInit);

  if (!publicKey) {
    throw createError("Unsupported wallet contract for local ton_proof verification", 400);
  }

  if (normalized.wallet.walletPublicKey && toSafeHex(publicKey) !== normalized.wallet.walletPublicKey) {
    throw createError("Wallet public key does not match state init", 401);
  }

  const rawAddress = Address.parseRaw(normalized.wallet.walletAddressRaw);
  const derivedAddress = contractAddress(rawAddress.workChain, stateInit);

  if (!derivedAddress.equals(rawAddress)) {
    throw createError("Wallet address does not match state init", 401);
  }

  const domainBuffer = Buffer.from(normalized.proof.domain.value, "utf8");
  const workchainBuffer = Buffer.alloc(4);
  workchainBuffer.writeInt32BE(rawAddress.workChain, 0);

  const timestampBuffer = Buffer.alloc(8);
  timestampBuffer.writeBigUInt64LE(BigInt(normalized.proof.timestamp), 0);

  const domainLengthBuffer = Buffer.alloc(4);
  domainLengthBuffer.writeUInt32LE(normalized.proof.domain.lengthBytes, 0);

  const message = Buffer.concat([
    Buffer.from(TON_PROOF_PREFIX, "utf8"),
    workchainBuffer,
    rawAddress.hash,
    domainLengthBuffer,
    domainBuffer,
    timestampBuffer,
    Buffer.from(normalized.proof.payload, "utf8"),
  ]);
  const messageHash = sha256(message);
  const fullMessage = Buffer.concat([
    Buffer.from([0xff, 0xff]),
    Buffer.from(TON_CONNECT_PREFIX, "utf8"),
    messageHash,
  ]);
  const signedHash = sha256(fullMessage);

  if (!nacl.sign.detached.verify(signedHash, normalized.proof.signature, publicKey)) {
    throw createError("Wallet proof signature is invalid", 401);
  }

  return {
    wallet: {
      walletName: normalized.wallet.walletName,
      walletAppName: normalized.wallet.walletAppName,
      walletAddress: normalized.wallet.walletAddress || rawAddress.toString({ testOnly: normalized.wallet.walletChain === "-3" }),
      walletAddressRaw: rawAddress.toRawString(),
      walletChain: normalized.wallet.walletChain,
      walletPublicKey: toSafeHex(publicKey),
    },
    proof: {
      payload: normalized.proof.payload,
      timestamp: normalized.proof.timestamp,
      domain: normalized.proof.domain.value,
    },
  };
}
