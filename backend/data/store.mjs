import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { Address, beginCell, Cell, toNano } from "@ton/core";
import { prisma } from "./prisma.mjs";
import { createStorageKey, deleteStoredObject, ensureStorageRoot, getStoredObjectStats, getStorageProvider, resolveStoragePath, writeBufferToStorage, writeUploadStream } from "../storage/object-storage.mjs";
import { buildUploadPath, buildUploadTokenExpiration, createUploadToken, hashUploadToken } from "../storage/presign.mjs";
import { getEntryContentType, importGenerateLayersFromZip, importUploadArchiveFromZip, readZipEntryBuffer, renderGeneratePreviewSvg } from "../importers/upload-importer.mjs";
import { parseStickerZipArchive } from "../importers/sticker-importer.mjs";
import { createBlockchainExecutionService } from "../lib/blockchain-execution.mjs";
import { buildNormalizedStickerPrompt, createAiVideoProvider, getConfiguredAiVideoProviderName, getProviderCostCentsPerClip } from "../lib/sticker-ai.mjs";
import { convertToVideoStickerWebm, generateVideoStickerPreview } from "../lib/sticker-ffmpeg.mjs";
import { createUserOwnedStickerSet, buildClaimBotStartUrl, getTelegramStickerClaimMode } from "../lib/sticker-telegram.mjs";
import { buildNftCollectionDeploy, buildNftItemMintTransaction } from "../lib/ton-nft-contract.mjs";
import { detectStickerAssetFormat, validateTgsLikeBuffer, validateVideoSticker } from "../lib/sticker-validators.mjs";
import { ACTIONS, MOODS, generateTgsFromPrompt } from "../lib/tgs/index.mjs";
import { signPublicAssetToken, verifyPublicAssetToken } from "../lib/public-tokens.mjs";
import { recordWorkerHeartbeat } from "../lib/health.mjs";

const placeholderCardImages = [
  "https://images.unsplash.com/photo-1672239272089-250c32c3e2e2?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxORlQlMjBkaWdpdGFsJTIwYXJ0JTIwY29sbGVjdGlvbiUyMGNvbG9yZnVsfGVufDF8fHx8MTc3NjUxNzMxM3ww&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
  "https://images.unsplash.com/photo-1762258344624-52d8c3b74c66?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxhYnN0cmFjdCUyMDNEJTIwZ2VvbWV0cmljJTIwZGFya3xlbnwxfHx8fDE3NzY1MTczMTN8MA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
  "https://images.unsplash.com/photo-1668720854839-a9a746084fe5?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxjeWJlciUyMGZ1dHVyaXN0aWMlMjBuZW9uJTIwYXJ0fGVufDF8fHx8MTc3NjUxNzMxNHww&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
  "https://images.unsplash.com/photo-1563305096-9af2877f57f9?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxhYnN0cmFjdCUyMHNwYWNlJTIwbmVidWxhJTIwZGFya3xlbnwxfHx8fDE3NzY1MTczMTV8MA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
  "https://images.unsplash.com/photo-1768766525092-adbc1cffa02d?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxhYnN0cmFjdCUyMGRpZ2l0YWwlMjBncmFkaWVudCUyMGJsdWUlMjBwdXJwbGV8ZW58MXx8fHwxNzc2NTE3MzE0fDA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
  "https://images.unsplash.com/photo-1671212684958-2e59c6bafaea?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxyb2JvdCUyMHBpeGVsJTIwYXJ0JTIwY2hhcmFjdGVyfGVufDF8fHx8MTc3NjUxNzMxNXww&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
  "https://images.unsplash.com/photo-1716889033775-b93550f8247b?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxjb2xvcmZ1bCUyMGFic3RyYWN0JTIwcGFpbnRpbmclMjBtb2Rlcm58ZW58MXx8fHwxNzc2NTE3MzE1fDA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
  "https://images.unsplash.com/photo-1741642823669-1aeb6637879c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxhYnN0cmFjdCUyMGRhcmslMjBibHVlJTIwY3J5c3RhbHxlbnwxfHx8fDE3NzY1MTczMTN8MA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
];

const previewSets = [
  [
    "https://images.unsplash.com/photo-1668720854839-a9a746084fe5?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxjeWJlciUyMGZ1dHVyaXN0aWMlMjBuZW9uJTIwYXJ0fGVufDF8fHx8MTc3NjUxNzMxNHww&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
    "https://images.unsplash.com/photo-1768766525092-adbc1cffa02d?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxhYnN0cmFjdCUyMGRpZ2l0YWwlMjBncmFkaWVudCUyMGJsdWUlMjBwdXJwbGV8ZW58MXx8fHwxNzc2NTE3MzE0fDA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
    "https://images.unsplash.com/photo-1716889033775-b93550f8247b?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxjb2xvcmZ1bCUyMGFic3RyYWN0JTIwcGFpbnRpbmclMjBtb2Rlcm58ZW58MXx8fHwxNzc2NTE3MzE1fDA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
    "https://images.unsplash.com/photo-1671212684958-2e59c6bafaea?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxyb2JvdCUyMHBpeGVsJTIwYXJ0JTIwY2hhcmFjdGVyfGVufDF8fHx8MTc3NjUxNzMxNXww&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
  ],
  [
    "https://images.unsplash.com/photo-1762258344624-52d8c3b74c66?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxhYnN0cmFjdCUyMDNEJTIwZ2VvbWV0cmljJTIwZGFya3xlbnwxfHx8fDE3NzY1MTczMTN8MA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
    "https://images.unsplash.com/photo-1563305096-9af2877f57f9?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxhYnN0cmFjdCUyMHNwYWNlJTIwbmVidWxhJTIwZGFya3xlbnwxfHx8fDE3NzY1MTczMTV8MA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
    "https://images.unsplash.com/photo-1741642823669-1aeb6637879c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxhYnN0cmFjdCUyMGRhcmslMjBibHVlJTIwY3J5c3RhbHxlbnwxfHx8fDE3NzY1MTczMTN8MA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
    "https://images.unsplash.com/photo-1672239272089-250c32c3e2e2?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxORlQlMjBkaWdpdGFsJTIwYXJ0JTIwY29sbGVjdGlvbiUyMGNvbG9yZnVsfGVufDF8fHx8MTc3NjUxNzMxM3ww&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
  ],
];

const homeFaqs = [
  { q: "What wallets are supported?", a: "Tonkeeper, MyTonWallet, Tonhub, and OpenMask." },
  { q: "How much does it cost?", a: "Only TON gas fees. Platform-side deploy flow is free." },
  { q: "Can I set up allowlists?", a: "Yes. Each collection can have multiple sale phases with different access rules." },
  { q: "Is metadata TON-compatible?", a: "The backend is structured for TON NFT workflows and marketplace-ready metadata." },
];

const compatibility = [
  { label: "Wallets", sub: "Tonkeeper, MyTonWallet, Tonhub" },
  { label: "Markets", sub: "Getgems, Fragment, TON-ready listings" },
  { label: "Standards", sub: "TEP-62, TEP-64 and sale-phase aware flows" },
];

const uploadKindConfig = {
  source_archive: {
    allowedContentTypes: new Set([
      "application/zip",
      "application/x-zip-compressed",
      "application/octet-stream",
      "application/x-7z-compressed",
      "application/x-tar",
    ]),
    maxBytes: 512 * 1024 * 1024,
  },
  image: {
    allowedContentTypes: new Set([
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/gif",
      "image/svg+xml",
    ]),
    maxBytes: 50 * 1024 * 1024,
  },
  metadata: {
    allowedContentTypes: new Set([
      "application/json",
      "text/plain",
    ]),
    maxBytes: 10 * 1024 * 1024,
  },
  preview: {
    allowedContentTypes: new Set([
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/svg+xml",
    ]),
    maxBytes: 25 * 1024 * 1024,
  },
  other: {
    allowedContentTypes: new Set([
      "application/octet-stream",
      "text/plain",
    ]),
    maxBytes: 25 * 1024 * 1024,
  },
};

const dashboardStatsConfig = [
  { label: "Collections", color: "text-primary" },
  { label: "Live", color: "text-emerald-400" },
  { label: "Minted", color: "text-cyan-400" },
  { label: "Revenue", color: "text-amber-400" },
];

const importJobsInFlight = new Set();
const stickerGenerationJobsInFlight = new Set();
const publishJobsInFlight = new Set();
const stickerClaimJobsInFlight = new Set();
let publishWorkerStarted = false;
let stickerWorkersStarted = false;
const PUBLISH_JOB_STALE_MS = 10 * 60 * 1000;
const STICKER_GENERATION_STALE_MS = 10 * 60 * 1000;
const STICKER_CLAIM_LOCK_MS = 2 * 60 * 1000;
const STICKER_CLAIM_MAX_ATTEMPTS = 3;
const TGS_GENERATION_COST_CENTS = 5;
const TON_MINT_TRANSACTION_TTL_SECONDS = 5 * 60;
const TON_MINT_ORDER_TTL_MS = TON_MINT_TRANSACTION_TTL_SECONDS * 1000;
const TON_MINT_ORDER_HISTORY_LIMIT = 50;
const TON_NFT_DEPLOY_ORDER_TTL_MS = 10 * 60 * 1000;
const TON_NFT_DEPLOY_ORDER_HISTORY_LIMIT = 10;
const TON_NFT_FULFILLMENT_BATCH_LIMIT = Math.max(1, Math.min(10, Number(process.env.TON_NFT_FULFILLMENT_BATCH_LIMIT) || 4));
const TON_NFT_DEPLOY_VERIFY_TIMEOUT_MS = Math.max(3_000, Number(process.env.TON_NFT_DEPLOY_VERIFY_TIMEOUT_MS) || 12_000);
const TON_PAYMENT_VERIFY_TIMEOUT_MS = Math.max(5_000, Number(process.env.TON_PAYMENT_VERIFY_TIMEOUT_MS) || 45_000);
const TON_PAYMENT_VERIFY_INTERVAL_MS = Math.max(1_000, Number(process.env.TON_PAYMENT_VERIFY_INTERVAL_MS) || 3_000);
const TGS_PACK_PRESETS = [
  { suffix: "01_wave_hello", action: "wave", mood: "happy" },
  { suffix: "02_laugh", action: "laugh", mood: "laughing" },
  { suffix: "03_thumbs_up", action: "thumbs_up", mood: "happy" },
  { suffix: "04_angry", action: "angry_puff", mood: "angry" },
  { suffix: "05_love", action: "heart_hug", mood: "love" },
  { suffix: "06_sleepy", action: "sleepy_hug", mood: "sleepy" },
];
const TGS_ACTIONS = new Set(ACTIONS);
const TGS_MOODS = new Set(MOODS);
const aiVideoProvider = createAiVideoProvider();

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function getStringHash(value) {
  return Array.from(String(value ?? "")).reduce((hash, character) => ((hash * 31) + character.charCodeAt(0)) >>> 0, 0);
}

function slugify(value) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function wait(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function normalizeCollectionKind(value) {
  const normalized = String(value ?? "").trim().toLowerCase();

  if (normalized === "sticker_pack" || normalized === "sbt") {
    return normalized;
  }

  return "nft";
}

function normalizeExecutionMode(value) {
  return String(value ?? "").trim().toLowerCase() === "on_chain" ? "on_chain" : "simulation";
}

function buildCollectionPublicLinks(slug) {
  const safeSlug = slugify(slug) || `collection-${randomUUID().slice(0, 8)}`;
  return {
    mintPageUrl: `https://onmint.app/collection/${safeSlug}`,
    shortLink: `https://onmint.app/c/${safeSlug.slice(0, 24)}`,
    embedCode: `<iframe src="https://onmint.app/embed/${safeSlug}" width="100%" height="300"></iframe>`,
  };
}

function buildStickerAssetContentUrl(assetId) {
  return `/api/sticker-assets/${encodeURIComponent(String(assetId))}/content`;
}

function buildStickerAssetPreviewUrl(assetId) {
  return `/api/sticker-assets/${encodeURIComponent(String(assetId))}/preview`;
}

function buildStickerAssetLottieUrl(assetId) {
  return `/api/sticker-assets/${encodeURIComponent(String(assetId))}/lottie`;
}

function buildStickerGenerationJobOutputUrl(jobId) {
  return `/api/sticker-generation-jobs/${encodeURIComponent(String(jobId))}/output`;
}

function buildStickerGenerationJobPreviewUrl(jobId) {
  return `/api/sticker-generation-jobs/${encodeURIComponent(String(jobId))}/preview`;
}

function formatCompactNumber(value) {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }

  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}K`;
  }

  return value.toString();
}

function formatTon(value) {
  return value.toLocaleString("en-US", {
    maximumFractionDigits: 1,
  });
}

function parseDurationToHours(value) {
  const normalized = String(value || "").toLowerCase();

  if (!normalized) {
    return Number.POSITIVE_INFINITY;
  }

  let totalMinutes = 0;
  let matched = false;

  for (const match of normalized.matchAll(/(\d+)\s*([dhm])/g)) {
    const amount = Number(match[1]);

    if (!Number.isFinite(amount)) {
      continue;
    }

    matched = true;

    if (match[2] === "d") {
      totalMinutes += amount * 24 * 60;
    } else if (match[2] === "h") {
      totalMinutes += amount * 60;
    } else if (match[2] === "m") {
      totalMinutes += amount;
    }
  }

  return matched ? totalMinutes / 60 : Number.POSITIVE_INFINITY;
}

function parseActivityAgeToMinutes(value) {
  const normalized = String(value || "").toLowerCase().trim();
  const match = normalized.match(/^(\d+)\s*([mhd])$/);

  if (!match) {
    return Number.POSITIVE_INFINITY;
  }

  const amount = Number(match[1]);

  if (!Number.isFinite(amount)) {
    return Number.POSITIVE_INFINITY;
  }

  if (match[2] === "m") {
    return amount;
  }

  if (match[2] === "h") {
    return amount * 60;
  }

  return amount * 24 * 60;
}

function getCollectionProgress(collection) {
  return collection.totalSupply > 0 ? collection.minted / collection.totalSupply : 0;
}

function compareNumbers(left, right) {
  if (left < right) {
    return -1;
  }

  if (left > right) {
    return 1;
  }

  return 0;
}

function compareBooleans(left, right) {
  return compareNumbers(Number(right), Number(left));
}

function getStatusRank(status) {
  if (status === "Live") {
    return 0;
  }

  if (status === "Upcoming") {
    return 1;
  }

  if (status === "Closed") {
    return 2;
  }

  if (status === "Sold Out") {
    return 3;
  }

  return 4;
}

function compareCollectionsForDiscovery(left, right) {
  const statusRankComparison = compareNumbers(getStatusRank(left.status), getStatusRank(right.status));

  if (statusRankComparison !== 0) {
    return statusRankComparison;
  }

  if (left.status === "Live") {
    const progressComparison = compareNumbers(getCollectionProgress(right), getCollectionProgress(left));

    if (progressComparison !== 0) {
      return progressComparison;
    }

    const activityComparison = compareNumbers(
      parseActivityAgeToMinutes(left.activity?.[0]?.time),
      parseActivityAgeToMinutes(right.activity?.[0]?.time),
    );

    if (activityComparison !== 0) {
      return activityComparison;
    }

    const timeLeftComparison = compareNumbers(
      parseDurationToHours(left.timeLeft),
      parseDurationToHours(right.timeLeft),
    );

    if (timeLeftComparison !== 0) {
      return timeLeftComparison;
    }

    return compareNumbers(right.minted, left.minted);
  }

  if (left.status === "Upcoming") {
    const startTimeComparison = compareNumbers(
      parseDurationToHours(left.timeLeft),
      parseDurationToHours(right.timeLeft),
    );

    if (startTimeComparison !== 0) {
      return startTimeComparison;
    }

    const verifiedComparison = compareBooleans(left.verified, right.verified);

    if (verifiedComparison !== 0) {
      return verifiedComparison;
    }

    return compareNumbers(right.totalSupply, left.totalSupply);
  }

  if (left.status === "Sold Out") {
    const revenueComparison = compareNumbers(right.revenueTon, left.revenueTon);

    if (revenueComparison !== 0) {
      return revenueComparison;
    }

    const mintedComparison = compareNumbers(right.minted, left.minted);

    if (mintedComparison !== 0) {
      return mintedComparison;
    }
  }

  return left.name.localeCompare(right.name);
}

function compareCollectionsEndingSoon(left, right) {
  const progressComparison = compareNumbers(getCollectionProgress(right), getCollectionProgress(left));

  if (progressComparison !== 0) {
    return progressComparison;
  }

  const timeLeftComparison = compareNumbers(
    parseDurationToHours(left.timeLeft),
    parseDurationToHours(right.timeLeft),
  );

  if (timeLeftComparison !== 0) {
    return timeLeftComparison;
  }

  return compareNumbers(right.minted, left.minted);
}

function sortCollectionsForDiscovery(collections) {
  return [...collections].sort(compareCollectionsForDiscovery);
}

function getConfiguredAdminTelegramIds() {
  return new Set(
    String(process.env.TELEGRAM_ADMIN_IDS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
}

function createSeedCollection(seed, index) {
  const priceTon = Number(seed.priceTon);
  const totalSupply = Number(seed.totalSupply);
  const minted = Number(seed.minted);
  const holders = Math.max(0, Math.round(minted * 0.93));
  const revenueTon = Number(seed.revenueTon ?? priceTon * minted);
  const previewImages = previewSets[index % previewSets.length];
  const publicLinks = buildCollectionPublicLinks(seed.slug);

  const collection = {
    id: String(seed.id),
    slug: seed.slug,
    kind: normalizeCollectionKind(seed.kind),
    executionMode: normalizeExecutionMode(seed.executionMode),
    name: seed.name,
    symbol: seed.symbol,
    creator: seed.creator,
    verified: seed.verified,
    status: seed.status,
    priceTon,
    totalSupply,
    minted,
    holders,
    revenueTon,
    availableTon: Math.max(0, Math.round(revenueTon * 0.8)),
    royaltyPercent: seed.royaltyPercent ?? 5,
    description: seed.description,
    cardImage: placeholderCardImages[index % placeholderCardImages.length],
    bannerImage: placeholderCardImages[index % placeholderCardImages.length],
    previewImages,
    timeLeft: seed.timeLeft ?? "4d 12h left",
    maxPerWallet: seed.maxPerWallet ?? 5,
    contractAddress: seed.contractAddress,
    avatarText: seed.name
      .split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase(),
    websiteUrl: seed.websiteUrl ?? `https://onmint.app/${seed.slug}`,
    telegramUrl: seed.telegramUrl ?? `https://t.me/${seed.slug.replace(/-/g, "_")}`,
    mintPageUrl: publicLinks.mintPageUrl,
    shortLink: publicLinks.shortLink,
    embedCode: publicLinks.embedCode,
    options: {
      blindMint: seed.options?.blindMint ?? false,
      revealLater: seed.options?.revealLater ?? false,
      galleryMint: seed.options?.galleryMint ?? false,
      ...(seed.options ? clone(seed.options) : {}),
    },
    salePhases: clone(seed.salePhases),
    allowlist: clone(seed.allowlist),
    activity: clone(seed.activity),
    analytics: clone(seed.analytics),
    payoutSplits: clone(seed.payoutSplits),
    ownerAddress: "EQBv...kF",
  };

  const config = buildLegacyCollectionConfig(collection);

  return {
    ...collection,
    draftConfig: config,
    publishedConfig: config,
    configVersion: 1,
    publishedAt: new Date().toISOString(),
  };
}

function buildCollectionCard(collection) {
  const stickerPack = collection?.options?.stickerPack && typeof collection.options.stickerPack === "object" && !Array.isArray(collection.options.stickerPack)
    ? collection.options.stickerPack
    : null;
  const publishedConfig = getPublishedCollectionConfig(collection);
  const salePhases = publishedConfig ? summarizeSalePhases(publishedConfig, collection) : collection.salePhases;

  return {
    id: collection.id,
    slug: collection.slug,
    kind: collection.kind,
    executionMode: collection.executionMode,
    name: collection.name,
    creator: collection.creator,
    verified: collection.verified,
    price: `${collection.priceTon} TON`,
    priceTon: collection.priceTon,
    minted: collection.minted,
    total: collection.totalSupply,
    status: collection.status,
    img: collection.cardImage,
    timeLeft: collection.timeLeft,
    activePhase: salePhases.find((phase) => phase.status === "Active")?.name ?? null,
    stickerCount: Number(stickerPack?.stickerCount) || 0,
    stickerFormat: stickerPack?.format ? String(stickerPack.format) : null,
    isExperimental: collection.kind === "sbt",
  };
}

function getPhaseFallbackMintLedger(collection, phaseId) {
  if (!phaseId) {
    return {};
  }

  const publishedConfig = getPublishedCollectionConfig(collection);

  if (!publishedConfig) {
    return {};
  }

  const mintedPhaseIds = publishedConfig.salePhases
    .filter((phase) => normalizeIntegerValue(phase.minted, 0, 0) > 0)
    .map((phase) => phase.id);

  if (mintedPhaseIds.length === 1 && mintedPhaseIds[0] === phaseId) {
    return getCollectionMintLedger(collection);
  }

  return {};
}

function getSessionMintWalletKey(sessionRecord) {
  if (!sessionRecord) {
    return null;
  }

  return String(sessionRecord.walletAddressRaw || sessionRecord.walletAddress || "").trim() || null;
}

function getSessionMintWalletCandidates(sessionRecord) {
  const candidates = new Set();

  if (sessionRecord?.walletAddressRaw) {
    candidates.add(String(sessionRecord.walletAddressRaw).trim());
  }

  if (sessionRecord?.walletAddress) {
    candidates.add(String(sessionRecord.walletAddress).trim());
  }

  return [...candidates].filter(Boolean);
}

function getCollectionMintLedger(collection) {
  const ledger = collection?.options?.mintLedger;

  if (!ledger || typeof ledger !== "object" || Array.isArray(ledger)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(ledger)
      .map(([key, value]) => [String(key), Math.max(0, Number(value) || 0)])
      .filter(([key]) => Boolean(key)),
  );
}

function getCollectionTonMintOrders(collection) {
  const orders = collection?.options?.tonMintOrders;

  if (!orders || typeof orders !== "object" || Array.isArray(orders)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(orders)
      .filter(([orderId, order]) => orderId && order && typeof order === "object" && !Array.isArray(order)),
  );
}

function pruneTonMintOrders(orders) {
  const now = Date.now();
  const sortedEntries = Object.entries(orders ?? {})
    .filter(([, order]) => order && typeof order === "object" && !Array.isArray(order))
    .filter(([, order]) => {
      if (order.status === "confirmed") {
        return true;
      }

      const expiresAtMs = Date.parse(String(order.expiresAt ?? ""));
      return Number.isFinite(expiresAtMs) && expiresAtMs > now - TON_MINT_ORDER_TTL_MS;
    })
    .sort(([, left], [, right]) => Date.parse(String(right.createdAt ?? "")) - Date.parse(String(left.createdAt ?? "")));

  return Object.fromEntries(sortedEntries.slice(0, TON_MINT_ORDER_HISTORY_LIMIT));
}

function getCollectionTonNftContract(collection) {
  const contract = collection?.options?.tonNftContract;

  if (!contract || typeof contract !== "object" || Array.isArray(contract)) {
    return null;
  }

  return contract;
}

function getCollectionTonNftDeployOrders(collection) {
  const orders = getCollectionTonNftContract(collection)?.deployOrders;

  if (!orders || typeof orders !== "object" || Array.isArray(orders)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(orders)
      .filter(([orderId, order]) => orderId && order && typeof order === "object" && !Array.isArray(order)),
  );
}

function getCollectionOnChainFulfillments(collection) {
  const fulfillments = collection?.options?.onChainFulfillments;

  if (!Array.isArray(fulfillments)) {
    return [];
  }

  return fulfillments
    .filter((item) => item && typeof item === "object" && !Array.isArray(item))
    .map((item) => ({
      ...item,
      id: normalizeOptionalString(item.id) ?? randomUUID().replace(/-/g, ""),
      status: normalizeOptionalString(item.status) ?? "pending",
      itemIndex: Math.max(0, Number(item.itemIndex) || 0),
      tokenId: normalizeOptionalString(item.tokenId) ?? formatTokenId((Number(item.itemIndex) || 0) + 1),
      walletAddress: normalizeOptionalString(item.walletAddress) ?? "",
      itemContentPath: normalizeOptionalString(item.itemContentPath) ?? `${Math.max(0, Number(item.itemIndex) || 0)}.json`,
      createdAt: normalizeOptionalString(item.createdAt) ?? new Date(0).toISOString(),
    }))
    .filter((item) => item.walletAddress);
}

function buildOnChainFulfillmentSummary(collection) {
  const items = getCollectionOnChainFulfillments(collection);
  const pending = items.filter((item) => item.status === "pending" || item.status === "prepared").length;
  const submitted = items.filter((item) => item.status === "submitted").length;
  const fulfilled = items.filter((item) => item.status === "fulfilled").length;

  return {
    pending,
    submitted,
    fulfilled,
    total: items.length,
    items: items.slice(-25).reverse(),
  };
}

function pruneTonNftDeployOrders(orders) {
  const now = Date.now();
  const sortedEntries = Object.entries(orders ?? {})
    .filter(([, order]) => order && typeof order === "object" && !Array.isArray(order))
    .filter(([, order]) => {
      if (order.status === "deployed" || order.status === "submitted") {
        return true;
      }

      const expiresAtMs = Date.parse(String(order.expiresAt ?? ""));
      return Number.isFinite(expiresAtMs) && expiresAtMs > now - TON_NFT_DEPLOY_ORDER_TTL_MS;
    })
    .sort(([, left], [, right]) => Date.parse(String(right.createdAt ?? "")) - Date.parse(String(left.createdAt ?? "")));

  return Object.fromEntries(sortedEntries.slice(0, TON_NFT_DEPLOY_ORDER_HISTORY_LIMIT));
}

function getTonNetwork() {
  return String(process.env.TON_NETWORK ?? "").trim().toLowerCase() === "testnet" ? "testnet" : "mainnet";
}

function getTonCenterApiBase() {
  const configuredBase = normalizeOptionalString(process.env.TONCENTER_API_BASE_URL ?? process.env.TONCENTER_API_BASE);

  if (configuredBase) {
    return configuredBase.replace(/\/+$/, "");
  }

  return getTonNetwork() === "testnet"
    ? "https://testnet.toncenter.com/api/v3"
    : "https://toncenter.com/api/v3";
}

function getConfiguredTonTreasuryAddress(collection) {
  const rawAddress = normalizeOptionalString(process.env.TON_TREASURY_ADDRESS)
    ?? normalizeOptionalString(process.env.TON_COLLECTION_OWNER_ADDRESS)
    ?? normalizeOptionalString(collection?.ownerAddress);

  if (!rawAddress) {
    throw createHttpError(500, "TON treasury address is not configured");
  }

  try {
    return Address.parse(rawAddress).toString({
      bounceable: false,
      testOnly: getTonNetwork() === "testnet",
      urlSafe: true,
    });
  } catch {
    throw createHttpError(500, "TON treasury address is invalid");
  }
}

function tonToNanoString(value) {
  const numericValue = Number(value);

  if (!Number.isFinite(numericValue) || numericValue < 0) {
    throw createHttpError(400, "Invalid TON amount");
  }

  return toNano(numericValue.toFixed(9)).toString();
}

function buildTonMintComment(collectionId, orderId) {
  return `onmint:${String(collectionId).slice(0, 8)}:${String(orderId).slice(0, 16)}`;
}

function buildTonCommentPayload(comment) {
  return beginCell()
    .storeUint(0, 32)
    .storeStringTail(String(comment))
    .endCell()
    .toBoc()
    .toString("base64");
}

function decodeTonCommentPayload(body) {
  const normalizedBody = normalizeOptionalString(body);

  if (!normalizedBody) {
    return null;
  }

  try {
    const slice = Cell.fromBase64(normalizedBody).beginParse();

    if (slice.remainingBits < 32) {
      return null;
    }

    const opcode = slice.loadUint(32);

    if (opcode !== 0) {
      return null;
    }

    return slice.loadStringTail();
  } catch {
    return null;
  }
}

function normalizeTonAddressRaw(value) {
  const normalizedValue = normalizeOptionalString(value);

  if (!normalizedValue) {
    return null;
  }

  try {
    return Address.parse(normalizedValue).toRawString().toLowerCase();
  } catch {
    return normalizedValue.toLowerCase();
  }
}

function tonAddressesMatch(left, right) {
  const leftRaw = normalizeTonAddressRaw(left);
  const rightRaw = normalizeTonAddressRaw(right);
  return Boolean(leftRaw && rightRaw && leftRaw === rightRaw);
}

function hashTonTransactionBoc(value) {
  const normalizedValue = normalizeOptionalString(value);

  if (!normalizedValue) {
    return null;
  }

  return createHash("sha256").update(normalizedValue).digest("hex");
}

async function fetchTonCenterTransactions(params) {
  const base = getTonCenterApiBase();
  const baseUrl = new URL(base);
  const transactionsPath = `${baseUrl.pathname.replace(/\/+$/, "")}/transactions`;
  const url = new URL(transactionsPath, baseUrl.origin);
  url.searchParams.append("account", params.account);
  url.searchParams.set("limit", String(params.limit ?? 50));
  url.searchParams.set("sort", "desc");

  if (params.startUtime) {
    url.searchParams.set("start_utime", String(params.startUtime));
  }

  const headers = {
    Accept: "application/json",
  };
  const apiKey = normalizeOptionalString(process.env.TONCENTER_API_KEY);

  if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }

  const response = await fetch(url, { headers });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw createHttpError(502, `TON Center request failed: ${response.status}${text ? ` ${text.slice(0, 160)}` : ""}`);
  }

  const payload = await response.json();
  return Array.isArray(payload?.transactions) ? payload.transactions : [];
}

async function fetchTonCenterAccountState(address) {
  const base = getTonCenterApiBase();
  const baseUrl = new URL(base);
  const accountStatesPath = `${baseUrl.pathname.replace(/\/+$/, "")}/accountStates`;
  const url = new URL(accountStatesPath, baseUrl.origin);
  url.searchParams.append("address", address);
  url.searchParams.set("include_boc", "false");

  const headers = {
    Accept: "application/json",
  };
  const apiKey = normalizeOptionalString(process.env.TONCENTER_API_KEY);

  if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }

  const response = await fetch(url, { headers });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw createHttpError(502, `TON Center account request failed: ${response.status}${text ? ` ${text.slice(0, 160)}` : ""}`);
  }

  const payload = await response.json();
  return Array.isArray(payload?.accounts) ? payload.accounts[0] ?? null : null;
}

async function runTonCenterGetMethod(params) {
  const base = getTonCenterApiBase();
  const baseUrl = new URL(base);
  const runGetMethodPath = `${baseUrl.pathname.replace(/\/+$/, "")}/runGetMethod`;
  const url = new URL(runGetMethodPath, baseUrl.origin);
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const apiKey = normalizeOptionalString(process.env.TONCENTER_API_KEY);

  if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      address: params.address,
      method: params.method,
      stack: Array.isArray(params.stack) ? params.stack : [],
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw createHttpError(502, `TON Center get-method request failed: ${response.status}${text ? ` ${text.slice(0, 160)}` : ""}`);
  }

  const payload = await response.json();

  const exitCode = Number(payload?.exit_code ?? payload?.result?.exit_code ?? 0);

  if (Number.isFinite(exitCode) && exitCode !== 0) {
    throw createHttpError(502, `TON get-method ${params.method} failed with exit code ${exitCode}`);
  }

  if (payload?.ok === false) {
    throw createHttpError(502, `TON get-method ${params.method} failed: ${payload?.error ?? "unknown error"}`);
  }

  return payload;
}

function getTonStackItemValue(stackItem) {
  if (!stackItem) {
    return null;
  }

  if (Array.isArray(stackItem)) {
    return stackItem[1] ?? stackItem[0] ?? null;
  }

  if (typeof stackItem === "object") {
    return stackItem.value ?? stackItem.cell ?? stackItem.slice ?? stackItem.bytes ?? null;
  }

  return stackItem;
}

function getTonStackItemType(stackItem) {
  if (Array.isArray(stackItem)) {
    return String(stackItem[0] ?? "").toLowerCase();
  }

  if (stackItem && typeof stackItem === "object") {
    return String(stackItem.type ?? "").toLowerCase();
  }

  return "";
}

function parseTonAddressStackItem(stackItem) {
  const value = normalizeOptionalString(getTonStackItemValue(stackItem));

  if (!value) {
    return null;
  }

  try {
    return Address.parse(value).toString({
      bounceable: false,
      testOnly: getTonNetwork() === "testnet",
      urlSafe: true,
    });
  } catch {
    // Continue with BoC parsing below.
  }

  const itemType = getTonStackItemType(stackItem);

  if (!itemType || itemType === "cell" || itemType === "slice") {
    try {
      const address = Cell.fromBase64(value).beginParse().loadAddress();
      return address?.toString({
        bounceable: false,
        testOnly: getTonNetwork() === "testnet",
        urlSafe: true,
      }) ?? null;
    } catch {
      return null;
    }
  }

  return null;
}

async function resolveNftItemAddress(collectionAddress, itemIndex) {
  const payload = await runTonCenterGetMethod({
    address: collectionAddress,
    method: "get_nft_address_by_index",
    stack: [
      {
        type: "num",
        value: String(Math.max(0, Number(itemIndex) || 0)),
      },
    ],
  });
  const stack = Array.isArray(payload?.stack) ? payload.stack : Array.isArray(payload?.result?.stack) ? payload.result.stack : [];
  const itemAddress = parseTonAddressStackItem(stack[0]);

  if (!itemAddress) {
    throw createHttpError(502, "TON get_nft_address_by_index did not return an item address");
  }

  return itemAddress;
}

async function fetchNftItemData(itemAddress) {
  const payload = await runTonCenterGetMethod({
    address: itemAddress,
    method: "get_nft_data",
    stack: [],
  });
  const stack = Array.isArray(payload?.stack) ? payload.stack : Array.isArray(payload?.result?.stack) ? payload.result.stack : [];
  const ownerAddress = parseTonAddressStackItem(stack[3]);

  return {
    ownerAddress,
    rawStack: stack,
  };
}

async function verifyTonNftContractDeploy(order) {
  const deadline = Date.now() + TON_NFT_DEPLOY_VERIFY_TIMEOUT_MS;
  let lastError = null;

  while (Date.now() <= deadline) {
    try {
      const account = await fetchTonCenterAccountState(order.address);

      if (String(account?.status ?? "").toLowerCase() === "active") {
        return {
          orderId: order.id,
          verified: true,
          provider: "toncenter",
          network: getTonNetwork(),
          address: order.address,
          status: account.status,
          codeHash: normalizeOptionalString(account.code_hash),
          lastTransactionHash: normalizeOptionalString(account.last_transaction_hash),
          lastTransactionLt: normalizeOptionalString(account.last_transaction_lt),
          verifiedAt: new Date().toISOString(),
        };
      }
    } catch (error) {
      lastError = error;
    }

    if (Date.now() + TON_PAYMENT_VERIFY_INTERVAL_MS <= deadline) {
      await wait(TON_PAYMENT_VERIFY_INTERVAL_MS);
    } else {
      break;
    }
  }

  return {
    orderId: order.id,
    verified: false,
    provider: "toncenter",
    network: getTonNetwork(),
    address: order.address,
    pending: true,
    error: lastError instanceof Error ? lastError.message : null,
    checkedAt: new Date().toISOString(),
  };
}

async function verifyNftItemFulfillment(collection, fulfillment) {
  const contract = getCollectionTonNftContract(collection);
  const collectionAddress = normalizeOptionalString(contract?.address) ?? normalizeCollectionContractAddress(collection);

  if (!collectionAddress) {
    throw createHttpError(409, "TON NFT collection contract address is missing");
  }

  const itemAddress = await resolveNftItemAddress(collectionAddress, fulfillment.itemIndex);
  const account = await fetchTonCenterAccountState(itemAddress);
  const active = String(account?.status ?? "").toLowerCase() === "active";
  let itemData = null;
  let ownerMatches = false;
  let itemDataError = null;

  if (active) {
    try {
      itemData = await fetchNftItemData(itemAddress);
      ownerMatches = tonAddressesMatch(itemData.ownerAddress, fulfillment.walletAddress);
    } catch (error) {
      itemDataError = error instanceof Error ? error.message : String(error ?? "NFT item data unavailable");
    }
  }

  return {
    fulfillmentId: fulfillment.id,
    verified: active && ownerMatches,
    provider: "toncenter",
    network: getTonNetwork(),
    itemAddress,
    accountStatus: normalizeOptionalString(account?.status),
    ownerAddress: itemData?.ownerAddress ?? null,
    ownerMatches,
    lastTransactionHash: normalizeOptionalString(account?.last_transaction_hash),
    lastTransactionLt: normalizeOptionalString(account?.last_transaction_lt),
    itemDataError,
    checkedAt: new Date().toISOString(),
  };
}

function findMatchingTonPaymentTransaction(transactions, order) {
  const expectedAmountNano = BigInt(String(order.amountNano));

  for (const transaction of transactions) {
    const message = transaction?.in_msg;

    if (!message) {
      continue;
    }

    const valueNano = BigInt(String(message.value ?? "0"));
    const comment = decodeTonCommentPayload(message.message_content?.body);

    if (
      valueNano >= expectedAmountNano
      && comment === order.comment
      && tonAddressesMatch(message.destination ?? transaction.account, order.treasuryAddress)
      && tonAddressesMatch(message.source, order.walletAddress)
    ) {
      return {
        orderId: order.id,
        verified: true,
        provider: "toncenter",
        network: getTonNetwork(),
        hash: normalizeOptionalString(transaction.hash),
        lt: normalizeOptionalString(transaction.lt),
        traceId: normalizeOptionalString(transaction.trace_id),
        source: normalizeOptionalString(message.source),
        destination: normalizeOptionalString(message.destination ?? transaction.account),
        valueNano: valueNano.toString(),
        comment,
        transactionTime: transaction.now ? new Date(Number(transaction.now) * 1000).toISOString() : null,
        verifiedAt: new Date().toISOString(),
      };
    }
  }

  return null;
}

async function verifyTonMintPayment(order) {
  if (String(process.env.TON_PAYMENT_VERIFICATION_MODE ?? "").trim().toLowerCase() === "disabled") {
    return {
      orderId: order.id,
      verified: false,
      provider: "disabled",
      skippedAt: new Date().toISOString(),
    };
  }

  const startUtime = Math.max(0, Math.floor(Date.parse(order.createdAt) / 1000) - 120);
  const deadline = Date.now() + TON_PAYMENT_VERIFY_TIMEOUT_MS;
  let lastError = null;

  while (Date.now() <= deadline) {
    try {
      const transactions = await fetchTonCenterTransactions({
        account: order.treasuryAddress,
        startUtime,
        limit: 80,
      });
      const matchingTransaction = findMatchingTonPaymentTransaction(transactions, order);

      if (matchingTransaction) {
        return matchingTransaction;
      }
    } catch (error) {
      lastError = error;
    }

    if (Date.now() + TON_PAYMENT_VERIFY_INTERVAL_MS <= deadline) {
      await wait(TON_PAYMENT_VERIFY_INTERVAL_MS);
    } else {
      break;
    }
  }

  if (lastError) {
    throw lastError;
  }

  throw createHttpError(409, "TON payment is not indexed yet. Wait a few seconds and retry confirmation");
}

function getCollectionPhaseMintLedgers(collection) {
  const ledgers = collection?.options?.phaseMintLedger;

  if (!ledgers || typeof ledgers !== "object" || Array.isArray(ledgers)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(ledgers)
      .map(([phaseId, ledger]) => {
        if (!phaseId || !ledger || typeof ledger !== "object" || Array.isArray(ledger)) {
          return null;
        }

        return [
          String(phaseId),
          Object.fromEntries(
            Object.entries(ledger)
              .map(([walletKey, value]) => [String(walletKey), Math.max(0, Number(value) || 0)])
              .filter(([walletKey]) => Boolean(walletKey)),
          ),
        ];
      })
      .filter(Boolean),
  );
}

function getCollectionPhaseMintLedger(collection, phaseId) {
  if (!phaseId) {
    return {};
  }

  const phaseMintLedgers = getCollectionPhaseMintLedgers(collection);

  if (phaseMintLedgers[phaseId]) {
    return phaseMintLedgers[phaseId];
  }

  if (!getPublishedCollectionConfig(collection)) {
    return getCollectionMintLedger(collection);
  }

  return getPhaseFallbackMintLedger(collection, phaseId);
}

function getLedgerWalletMintCount(ledger, sessionRecord) {
  const walletCandidates = getSessionMintWalletCandidates(sessionRecord);

  if (walletCandidates.length === 0) {
    return 0;
  }

  return walletCandidates.reduce(
    (maxMinted, walletCandidate) => Math.max(maxMinted, Math.max(0, Number(ledger?.[walletCandidate]) || 0)),
    0,
  );
}

function getCollectionWalletMintCount(collection, sessionRecord) {
  return getLedgerWalletMintCount(getCollectionMintLedger(collection), sessionRecord);
}

function getPhaseWalletMintCount(collection, phaseId, sessionRecord) {
  return getLedgerWalletMintCount(getCollectionPhaseMintLedger(collection, phaseId), sessionRecord);
}

function parseExpectedConfigVersion(rawValue) {
  const expectedVersion = Number(rawValue);

  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw createHttpError(400, "A valid expected config version is required");
  }

  return expectedVersion;
}

function formatTokenId(value) {
  return `#${value}`;
}

function shortenWalletLabel(address) {
  const normalized = String(address || "").trim();

  if (!normalized) {
    return "TON Wallet";
  }

  if (normalized.length <= 10) {
    return normalized;
  }

  return `${normalized.slice(0, 4)}...${normalized.slice(-4)}`;
}

function updateAnalyticsSummary(collection, holders) {
  const averageMintSize = holders > 0 ? (collection.minted / holders).toFixed(1) : "0";

  return Array.isArray(collection.analytics?.summary)
    ? collection.analytics.summary.map((item) => {
        if (item.label === "Minted") {
          return { ...item, value: formatCompactNumber(collection.minted) };
        }

        if (item.label === "Revenue") {
          return { ...item, value: `${formatCompactNumber(Math.round(collection.revenueTon))} TON` };
        }

        if (item.label === "Avg Size") {
          return { ...item, value: averageMintSize };
        }

        if (item.label === "Wallets") {
          return { ...item, value: formatCompactNumber(holders) };
        }

        return item;
      })
    : [];
}

function normalizeBoolean(value) {
  return Boolean(value);
}

function normalizeOptionalString(value) {
  const normalized = String(value ?? "").trim();
  return normalized || null;
}

function normalizeTextValue(value, fallback = "") {
  const normalized = String(value ?? "").trim();
  return normalized || fallback;
}

function normalizeFileName(value, fallback = "upload.bin") {
  const rawName = path.basename(String(value ?? "").trim()) || fallback;
  const sanitized = rawName
    .replace(/[\u0000-\u001f\u007f]+/g, "")
    .replace(/\s+/g, "-")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");

  return sanitized || fallback;
}

function normalizeUploadAssetKind(value) {
  const normalized = String(value ?? "").trim().toLowerCase();
  return Object.hasOwn(uploadKindConfig, normalized) ? normalized : "other";
}

function normalizeContentType(value, fallback = "application/octet-stream") {
  const normalized = String(value ?? "").trim().toLowerCase();
  return normalized || fallback;
}

function getUploadKindConstraints(kind) {
  return uploadKindConfig[normalizeUploadAssetKind(kind)] ?? uploadKindConfig.other;
}

function validateUploadRequestInput(input = {}) {
  const kind = normalizeUploadAssetKind(input.kind);
  const originalName = normalizeFileName(input.fileName ?? input.originalName);
  const contentType = normalizeContentType(input.contentType);
  const requestedSizeBytes = normalizeOptionalIntegerValue(input.sizeBytes, 1) ?? 0;
  const constraints = getUploadKindConstraints(kind);

  if (requestedSizeBytes > 0 && requestedSizeBytes > constraints.maxBytes) {
    throw createHttpError(400, `Upload exceeds the ${constraints.maxBytes} byte limit for ${kind}`);
  }

  if (!constraints.allowedContentTypes.has(contentType)) {
    throw createHttpError(400, `Content type "${contentType}" is not allowed for ${kind}`);
  }

  return {
    kind,
    originalName,
    contentType,
    requestedSizeBytes,
    metadata: input.metadata && typeof input.metadata === "object" ? clone(input.metadata) : {},
  };
}

function normalizeIntegerValue(value, fallback = 0, minimum = 0) {
  const parsed = Math.floor(Number(value));

  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.max(minimum, parsed);
}

function normalizeOptionalIntegerValue(value, minimum = 0) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const parsed = Math.floor(Number(value));

  if (!Number.isFinite(parsed)) {
    return null;
  }

  return Math.max(minimum, parsed);
}

function normalizeTonValue(value, fallback = 0) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.max(0, Number(parsed.toFixed(4)));
}

function formatTonValue(value) {
  const normalized = Number(value);

  if (!Number.isFinite(normalized)) {
    return "0";
  }

  const fixed = normalized.toFixed(4);
  return fixed.replace(/\.?0+$/, "");
}

function formatTonDisplay(value) {
  return `${formatTonValue(value)} TON`;
}

function parseDateInput(value) {
  if (!value) {
    return null;
  }

  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toIsoString(value) {
  const parsed = parseDateInput(value);
  return parsed ? parsed.toISOString() : null;
}

function formatDurationShort(totalMilliseconds) {
  if (!Number.isFinite(totalMilliseconds) || totalMilliseconds <= 0) {
    return "0m";
  }

  const totalMinutes = Math.max(1, Math.ceil(totalMilliseconds / 60_000));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  const chunks = [];

  if (days > 0) {
    chunks.push(`${days}d`);
  }

  if (hours > 0) {
    chunks.push(`${hours}h`);
  }

  if (days === 0 && minutes > 0) {
    chunks.push(`${minutes}m`);
  }

  return chunks.slice(0, 2).join(" ");
}

function deriveTimeLeftLabel(activePhase, upcomingPhase) {
  const now = Date.now();

  if (activePhase?.endsAt) {
    const endAt = parseDateInput(activePhase.endsAt);

    if (endAt && endAt.getTime() > now) {
      return `${formatDurationShort(endAt.getTime() - now)} left`;
    }
  }

  if (activePhase) {
    return "Live now";
  }

  if (upcomingPhase?.startsAt) {
    const startsAt = parseDateInput(upcomingPhase.startsAt);

    if (startsAt && startsAt.getTime() > now) {
      return `Starts in ${formatDurationShort(startsAt.getTime() - now)}`;
    }
  }

  return "Mint closed";
}

function toJsonComparableConfig(config) {
  if (!config || typeof config !== "object") {
    return null;
  }

  const normalized = clone(config);
  delete normalized.updatedAt;
  return normalized;
}

function isSameCollectionConfig(left, right) {
  return JSON.stringify(toJsonComparableConfig(left)) === JSON.stringify(toJsonComparableConfig(right));
}

function normalizeTraitVariant(variant, groupId, index) {
  const name = normalizeTextValue(variant?.name);

  if (!name) {
    return null;
  }

  return {
    id: normalizeTextValue(variant?.id, `${groupId}-variant-${index + 1}`),
    name,
    value: normalizeTextValue(variant?.value, name),
    weight: Math.max(0, Number(variant?.weight ?? 1) || 0),
    imageUrl: normalizeOptionalString(variant?.imageUrl),
  };
}

function normalizeTraitGroups(traits) {
  const usedNames = new Set();

  return clone(Array.isArray(traits) ? traits : [])
    .map((group, index) => {
      const name = normalizeTextValue(group?.name);

      if (!name) {
        return null;
      }

      const uniqueKey = name.toLowerCase();

      if (usedNames.has(uniqueKey)) {
        throw createHttpError(400, `Trait group "${name}" is duplicated`);
      }

      usedNames.add(uniqueKey);
      const id = normalizeTextValue(group?.id, `trait-group-${index + 1}`);
      const usedVariantNames = new Set();
      const variants = clone(Array.isArray(group?.variants) ? group.variants : [])
        .map((variant, variantIndex) => normalizeTraitVariant(variant, id, variantIndex))
        .filter((variant) => {
          if (!variant) {
            return false;
          }

          const key = variant.name.toLowerCase();

          if (usedVariantNames.has(key)) {
            throw createHttpError(400, `Trait variant "${variant.name}" is duplicated in "${name}"`);
          }

          usedVariantNames.add(key);
          return true;
        });

      return {
        id,
        name,
        required: normalizeBoolean(group?.required),
        variants,
      };
    })
    .filter(Boolean);
}

function normalizeAllowlistEntry(entry) {
  const address = normalizeTextValue(entry?.address);

  if (!address) {
    return null;
  }

  return {
    address,
    limit: Math.max(1, Number(entry?.limit ?? 1) || 1),
  };
}

function normalizeAllowlistSegments(segments) {
  const usedNames = new Set();

  return clone(Array.isArray(segments) ? segments : [])
    .map((segment, index) => {
      const name = normalizeTextValue(segment?.name, `Segment ${index + 1}`);
      const uniqueKey = name.toLowerCase();

      if (usedNames.has(uniqueKey)) {
        throw createHttpError(400, `Allowlist segment "${name}" is duplicated`);
      }

      usedNames.add(uniqueKey);
      const dedupedEntries = new Map();

      for (const entry of clone(Array.isArray(segment?.entries) ? segment.entries : [])
        .map(normalizeAllowlistEntry)
        .filter(Boolean)) {
        const existing = dedupedEntries.get(entry.address);

        if (!existing || existing.limit < entry.limit) {
          dedupedEntries.set(entry.address, entry);
        }
      }

      return {
        id: normalizeTextValue(segment?.id, `segment-${index + 1}`),
        name,
        entries: [...dedupedEntries.values()],
      };
    })
    .filter(Boolean);
}

function normalizeSalePhaseStatus(phase, totalSupply, collectionMinted = 0, now = Date.now()) {
  if (!phase) {
    return "Draft";
  }

  const startsAt = parseDateInput(phase.startsAt);
  const endsAt = parseDateInput(phase.endsAt);
  const minted = Math.max(0, Number(phase.minted) || 0);
  const supplyCap = normalizeOptionalIntegerValue(phase.supplyCap, 1);

  if (collectionMinted >= totalSupply) {
    return "Ended";
  }

  if (supplyCap !== null && minted >= supplyCap) {
    return "Ended";
  }

  if (endsAt && endsAt.getTime() <= now) {
    return "Ended";
  }

  if (startsAt && startsAt.getTime() > now) {
    return "Upcoming";
  }

  return "Active";
}

function validateSalePhaseTimeline(phases) {
  const sorted = [...phases]
    .map((phase) => ({
      ...phase,
      startsAtDate: parseDateInput(phase.startsAt),
      endsAtDate: parseDateInput(phase.endsAt),
    }))
    .sort((left, right) => (left.startsAtDate?.getTime() ?? 0) - (right.startsAtDate?.getTime() ?? 0));

  for (let index = 0; index < sorted.length; index += 1) {
    const current = sorted[index];

    if (!current.startsAtDate) {
      throw createHttpError(400, `Sale phase "${current.name}" is missing a valid start date`);
    }

    if (current.endsAtDate && current.endsAtDate.getTime() <= current.startsAtDate.getTime()) {
      throw createHttpError(400, `Sale phase "${current.name}" must end after it starts`);
    }

    const next = sorted[index + 1];

    if (!next) {
      continue;
    }

    if (!current.endsAtDate) {
      throw createHttpError(400, `Open-ended phase "${current.name}" must be the last sale phase`);
    }

    if (current.endsAtDate.getTime() > (next.startsAtDate?.getTime() ?? 0)) {
      throw createHttpError(400, `Sale phases "${current.name}" and "${next.name}" overlap`);
    }
  }
}

function normalizeSalePhases(phases, context = {}) {
  const {
    allowlistSegments = [],
    defaultPriceTon = 0,
    defaultWalletLimit = 1,
    totalSupply = 0,
    collectionMinted = 0,
  } = context;
  const segmentIds = new Set(allowlistSegments.map((segment) => segment.id));
  const usedNames = new Set();

  const normalized = clone(Array.isArray(phases) ? phases : [])
    .map((phase, index) => {
      const name = normalizeTextValue(phase?.name, `Phase ${index + 1}`);
      const uniqueKey = name.toLowerCase();

      if (usedNames.has(uniqueKey)) {
        throw createHttpError(400, `Sale phase "${name}" is duplicated`);
      }

      usedNames.add(uniqueKey);
      const access = phase?.access === "allowlist" ? "allowlist" : "public";
      const allowlistSegmentIds = clone(Array.isArray(phase?.allowlistSegmentIds) ? phase.allowlistSegmentIds : [])
        .map((value) => normalizeTextValue(value))
        .filter(Boolean)
        .filter((value, valueIndex, values) => values.indexOf(value) === valueIndex);

      if (access === "allowlist" && allowlistSegmentIds.length === 0) {
        throw createHttpError(400, `Sale phase "${name}" requires at least one allowlist segment`);
      }

      for (const segmentId of allowlistSegmentIds) {
        if (!segmentIds.has(segmentId)) {
          throw createHttpError(400, `Sale phase "${name}" references a missing allowlist segment`);
        }
      }

      return {
        id: normalizeTextValue(phase?.id, `phase-${index + 1}`),
        name,
        access,
        allowlistSegmentIds,
        priceTon: normalizeTonValue(phase?.priceTon ?? defaultPriceTon),
        walletLimit: normalizeOptionalIntegerValue(phase?.walletLimit ?? defaultWalletLimit, 1),
        supplyCap: normalizeOptionalIntegerValue(phase?.supplyCap, 1),
        startsAt: toIsoString(phase?.startsAt),
        endsAt: toIsoString(phase?.endsAt),
        minted: normalizeIntegerValue(phase?.minted, 0, 0),
      };
    })
    .filter(Boolean);

  validateSalePhaseTimeline(normalized);

  return normalized.map((phase) => ({
    ...phase,
    status: normalizeSalePhaseStatus(phase, totalSupply, collectionMinted),
    price: formatTonDisplay(phase.priceTon),
  }));
}

function flattenAllowlistSegments(segments) {
  const dedupedEntries = new Map();

  for (const segment of Array.isArray(segments) ? segments : []) {
    for (const entry of Array.isArray(segment?.entries) ? segment.entries : []) {
      const address = normalizeTextValue(entry?.address);

      if (!address) {
        continue;
      }

      const normalizedEntry = {
        address,
        limit: Math.max(1, Number(entry?.limit ?? 1) || 1),
      };
      const existing = dedupedEntries.get(address);

      if (!existing || existing.limit < normalizedEntry.limit) {
        dedupedEntries.set(address, normalizedEntry);
      }
    }
  }

  return [...dedupedEntries.values()];
}

function buildLegacyCollectionConfig(collection) {
  const baseSegmentId = collection.allowlist?.length ? "legacy-segment-main" : null;
  const now = Date.now();
  const activeIndex = collection.salePhases.findIndex((phase) => phase.status === "Active");
  const firstUpcomingIndex = collection.salePhases.findIndex((phase) => phase.status === "Upcoming");
  const parsedTimeLeftHours = parseDurationToHours(collection.timeLeft);
  const defaultPhaseDurationMs = 24 * 60 * 60 * 1000;
  const activeStartMs = now - (6 * 60 * 60 * 1000);
  const activeEndMs = Number.isFinite(parsedTimeLeftHours)
    ? now + parsedTimeLeftHours * 60 * 60 * 1000
    : activeStartMs + defaultPhaseDurationMs;
  const fallbackTimelineStartMs = now - Math.max(collection.salePhases.length, 1) * defaultPhaseDurationMs;
  const upcomingBaseStartMs = Number.isFinite(parsedTimeLeftHours)
    ? now + parsedTimeLeftHours * 60 * 60 * 1000
    : now + defaultPhaseDurationMs;

  const salePhases = collection.salePhases.map((phase, index) => {
    const isActive = phase.status === "Active";
    const isUpcoming = phase.status === "Upcoming";
    let startsAtMs = fallbackTimelineStartMs + index * defaultPhaseDurationMs;
    let endsAtMs = startsAtMs + defaultPhaseDurationMs;

    if (isActive) {
      startsAtMs = activeStartMs;
      endsAtMs = activeEndMs;
    } else if (activeIndex >= 0 && index < activeIndex) {
      endsAtMs = activeStartMs - ((activeIndex - index - 1) * defaultPhaseDurationMs);
      startsAtMs = endsAtMs - defaultPhaseDurationMs;
    } else if (firstUpcomingIndex >= 0 && index >= firstUpcomingIndex) {
      startsAtMs = upcomingBaseStartMs + ((index - firstUpcomingIndex) * defaultPhaseDurationMs);
      endsAtMs = startsAtMs + defaultPhaseDurationMs;
    }

    const priceTon = normalizeTonValue(String(phase.price ?? collection.priceTon).replace(/[^0-9.]+/g, ""), collection.priceTon);
    const access = phase.name.toLowerCase().includes("allowlist") && baseSegmentId ? "allowlist" : "public";

    return {
      id: normalizeTextValue(phase.id, `legacy-phase-${index + 1}`),
      name: normalizeTextValue(phase.name, `Phase ${index + 1}`),
      access,
      allowlistSegmentIds: access === "allowlist" && baseSegmentId ? [baseSegmentId] : [],
      priceTon,
      walletLimit: collection.maxPerWallet,
      supplyCap: null,
      startsAt: new Date(startsAtMs).toISOString(),
      endsAt: new Date(endsAtMs).toISOString(),
      minted: normalizeIntegerValue(phase.minted, 0, 0),
    };
  });

  return normalizeCollectionConfig({
    mode: collection.options?.galleryMint ? "generate" : "upload",
    name: collection.name,
    symbol: collection.symbol,
    description: collection.description,
    priceTon: collection.priceTon,
    totalSupply: collection.totalSupply,
    royaltyPercent: collection.royaltyPercent,
    maxPerWallet: collection.maxPerWallet,
    websiteUrl: collection.websiteUrl,
    telegramUrl: collection.telegramUrl,
    options: {
      blindMint: Boolean(collection.options?.blindMint),
      revealLater: Boolean(collection.options?.revealLater),
      galleryMint: Boolean(collection.options?.galleryMint),
    },
    traits: clone(collection.options?.traits ?? []),
    allowlistSegments: baseSegmentId
      ? [{ id: baseSegmentId, name: "Main allowlist", entries: clone(collection.allowlist) }]
      : [],
    salePhases,
  });
}

function normalizeCollectionConfig(input, baseCollection = {}) {
  const name = normalizeTextValue(input?.name ?? baseCollection.name);
  const description = normalizeTextValue(input?.description ?? baseCollection.description, "New TON collection created from the launch wizard.");
  const totalSupply = normalizeIntegerValue(input?.totalSupply ?? baseCollection.totalSupply, 0, 1);
  const priceTon = normalizeTonValue(input?.priceTon ?? baseCollection.priceTon);
  const maxPerWallet = normalizeIntegerValue(input?.maxPerWallet ?? baseCollection.maxPerWallet, 1, 1);
  const traits = normalizeTraitGroups(input?.traits);
  const allowlistSegments = normalizeAllowlistSegments(input?.allowlistSegments);
  const salePhases = normalizeSalePhases(input?.salePhases, {
    allowlistSegments,
    defaultPriceTon: priceTon,
    defaultWalletLimit: maxPerWallet,
    totalSupply,
    collectionMinted: normalizeIntegerValue(baseCollection.minted, 0, 0),
  });

  if (!name) {
    throw createHttpError(400, "Collection name is required");
  }

  if (!totalSupply) {
    throw createHttpError(400, "Total supply must be greater than zero");
  }

  if (salePhases.length === 0) {
    throw createHttpError(400, "At least one sale phase is required");
  }

  return {
    mode: input?.mode === "upload" ? "upload" : "generate",
    name,
    symbol: normalizeTextValue(input?.symbol ?? baseCollection.symbol, name.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase() || "NFT"),
    description,
    priceTon,
    totalSupply,
    royaltyPercent: normalizeTonValue(input?.royaltyPercent ?? baseCollection.royaltyPercent ?? 5, 5),
    maxPerWallet,
    websiteUrl: normalizeOptionalString(input?.websiteUrl ?? baseCollection.websiteUrl),
    telegramUrl: normalizeOptionalString(input?.telegramUrl ?? baseCollection.telegramUrl),
    options: {
      blindMint: normalizeBoolean(input?.options?.blindMint ?? baseCollection.options?.blindMint),
      revealLater: normalizeBoolean(input?.options?.revealLater ?? baseCollection.options?.revealLater),
      galleryMint: normalizeBoolean(input?.options?.galleryMint ?? baseCollection.options?.galleryMint),
    },
    traits,
    allowlistSegments,
    salePhases,
    updatedAt: new Date().toISOString(),
  };
}

function getEffectiveDraftConfig(collection) {
  if (collection?.draftConfig) {
    return normalizeCollectionConfig(collection.draftConfig, collection);
  }

  if (collection?.publishedConfig) {
    return normalizeCollectionConfig(collection.publishedConfig, collection);
  }

  return buildLegacyCollectionConfig(collection);
}

function getPublishedCollectionConfig(collection) {
  if (!collection?.publishedConfig) {
    return null;
  }

  return normalizeCollectionConfig(collection.publishedConfig, collection);
}

function validatePublishedPhaseMutations(nextConfig, publishedConfig) {
  if (!publishedConfig) {
    return;
  }

  const publishedPhasesById = new Map(publishedConfig.salePhases.map((phase) => [phase.id, phase]));

  for (const publishedPhase of publishedConfig.salePhases) {
    if (publishedPhase.minted <= 0) {
      continue;
    }

    const nextPhase = nextConfig.salePhases.find((phase) => phase.id === publishedPhase.id);

    if (!nextPhase) {
      throw createHttpError(409, `Phase "${publishedPhase.name}" already has mints and cannot be removed`);
    }

    const immutableFields = [
      "access",
      "startsAt",
      "endsAt",
      "walletLimit",
      "supplyCap",
      "priceTon",
    ];

    for (const field of immutableFields) {
      if (JSON.stringify(nextPhase[field]) !== JSON.stringify(publishedPhase[field])) {
        throw createHttpError(409, `Phase "${publishedPhase.name}" already has mints and cannot change "${field}"`);
      }
    }
  }

  for (const nextPhase of nextConfig.salePhases) {
    if (nextPhase.access !== "allowlist") {
      continue;
    }

    const linkedEntries = nextPhase.allowlistSegmentIds.flatMap((segmentId) => {
      const segment = nextConfig.allowlistSegments.find((candidate) => candidate.id === segmentId);
      return segment?.entries ?? [];
    });

    if (linkedEntries.length === 0) {
      throw createHttpError(400, `Allowlist phase "${nextPhase.name}" requires non-empty segments`);
    }

    const publishedPhase = publishedPhasesById.get(nextPhase.id);

    if (publishedPhase?.minted > 0) {
      const previousSegmentIds = JSON.stringify([...publishedPhase.allowlistSegmentIds].sort());
      const nextSegmentIds = JSON.stringify([...nextPhase.allowlistSegmentIds].sort());

      if (previousSegmentIds !== nextSegmentIds) {
        throw createHttpError(409, `Phase "${publishedPhase.name}" already has mints and cannot change its allowlist segments`);
      }
    }
  }
}

function summarizeSalePhases(config, collection) {
  return config.salePhases.map((phase) => ({
    id: phase.id,
    name: phase.name,
    status: normalizeSalePhaseStatus(phase, collection.totalSupply, collection.minted),
    access: phase.access,
    allowlistSegmentIds: clone(phase.allowlistSegmentIds),
    price: formatTonDisplay(phase.priceTon),
    priceTon: phase.priceTon,
    minted: normalizeIntegerValue(phase.minted, 0, 0),
    walletLimit: phase.walletLimit,
    supplyCap: phase.supplyCap,
    startsAt: phase.startsAt,
    endsAt: phase.endsAt,
  }));
}

function buildPublishedCollectionSummary(collection, config) {
  const salePhases = summarizeSalePhases(config, collection);
  const activePhase = salePhases.find((phase) => phase.status === "Active") ?? null;
  const upcomingPhase = salePhases.find((phase) => phase.status === "Upcoming") ?? null;
  const soldOut = collection.minted >= collection.totalSupply;
  const status = soldOut
    ? "Sold Out"
    : activePhase
      ? "Live"
      : upcomingPhase
        ? "Upcoming"
        : "Closed";

  return {
    status,
    priceTon: activePhase?.priceTon ?? upcomingPhase?.priceTon ?? config.priceTon,
    timeLeft: soldOut ? "Sold out" : deriveTimeLeftLabel(activePhase, upcomingPhase),
    maxPerWallet: activePhase?.walletLimit ?? config.maxPerWallet,
    salePhases,
    allowlist: flattenAllowlistSegments(config.allowlistSegments),
  };
}

function getActivePublishedPhase(collection, publishedConfig) {
  if (!publishedConfig) {
    const activePhase = collection.salePhases.find((phase) => phase.status === "Active") ?? null;

    return activePhase
      ? {
          ...activePhase,
          priceTon: normalizeTonValue(String(activePhase.price ?? collection.priceTon).replace(/[^0-9.]+/g, ""), collection.priceTon),
          walletLimit: collection.maxPerWallet,
          supplyCap: null,
          access: activePhase.name.toLowerCase().includes("allowlist") && collection.allowlist.length > 0 ? "allowlist" : "public",
          allowlistSegmentIds: [],
        }
      : null;
  }

  const salePhases = summarizeSalePhases(publishedConfig, collection);
  return salePhases.find((phase) => phase.status === "Active") ?? null;
}

function getPhaseWalletLimit(activePhase, collection) {
  return normalizeOptionalIntegerValue(activePhase?.walletLimit, 1) ?? collection.maxPerWallet;
}

function getAllowlistPhaseWalletLimit(sessionRecord, publishedConfig, activePhase) {
  if (!publishedConfig || activePhase?.access !== "allowlist") {
    return null;
  }

  const walletCandidates = getSessionMintWalletCandidates(sessionRecord);

  if (walletCandidates.length === 0) {
    return null;
  }

  let limit = null;

  for (const segmentId of activePhase.allowlistSegmentIds) {
    const segment = publishedConfig.allowlistSegments.find((candidate) => candidate.id === segmentId);

    if (!segment) {
      continue;
    }

    const entry = segment.entries.find((candidate) => walletCandidates.includes(candidate.address));

    if (entry) {
      limit = Math.max(limit ?? 0, entry.limit);
    }
  }

  return limit;
}

function getRemainingPhaseSupply(collection, activePhase) {
  const phaseCap = normalizeOptionalIntegerValue(activePhase?.supplyCap, 1);

  if (phaseCap === null) {
    return Math.max(0, collection.totalSupply - collection.minted);
  }

  return Math.max(0, phaseCap - normalizeIntegerValue(activePhase?.minted, 0, 0));
}

function syncDraftMintedCounts(draftConfig, publishedConfig) {
  if (!draftConfig) {
    return null;
  }

  const nextDraftConfig = normalizeCollectionConfig(draftConfig);
  const publishedPhaseMintedById = new Map((publishedConfig?.salePhases ?? []).map((phase) => [phase.id, normalizeIntegerValue(phase.minted, 0, 0)]));

  nextDraftConfig.salePhases = nextDraftConfig.salePhases.map((phase) => ({
    ...phase,
    minted: publishedPhaseMintedById.has(phase.id) ? publishedPhaseMintedById.get(phase.id) : phase.minted,
    status: publishedPhaseMintedById.has(phase.id)
      ? normalizeSalePhaseStatus(
          {
            ...phase,
            minted: publishedPhaseMintedById.get(phase.id),
          },
          nextDraftConfig.totalSupply,
          0,
        )
      : phase.status,
    price: formatTonDisplay(phase.priceTon),
  }));

  nextDraftConfig.updatedAt = new Date().toISOString();
  return nextDraftConfig;
}

function buildCollectionDetail(collection, sessionRecord = null) {
  const stickerPack = collection?.options?.stickerPack && typeof collection.options.stickerPack === "object" && !Array.isArray(collection.options.stickerPack)
    ? collection.options.stickerPack
    : null;
  const publishedConfig = getPublishedCollectionConfig(collection);
  const activePhase = getActivePublishedPhase(collection, publishedConfig);
  const walletMintedCount = getPhaseWalletMintCount(collection, activePhase?.id, sessionRecord);
  const allowlistWalletLimit = getAllowlistPhaseWalletLimit(sessionRecord, publishedConfig, activePhase);
  const effectiveWalletLimit = allowlistWalletLimit ?? getPhaseWalletLimit(activePhase, collection);
  const salePhases = publishedConfig ? summarizeSalePhases(publishedConfig, collection) : clone(collection.salePhases);
  const tonNftContract = buildTonNftContractSummary(collection);
  const onChainFulfillment = buildOnChainFulfillmentSummary(collection);

  return {
    id: collection.id,
    slug: collection.slug,
    kind: collection.kind,
    executionMode: collection.executionMode,
    name: collection.name,
    symbol: collection.symbol,
    creator: collection.creator,
    verified: collection.verified,
    status: collection.status,
    description: collection.description,
    bannerImage: collection.bannerImage,
    price: `${collection.priceTon} TON`,
    priceTon: collection.priceTon,
    minted: collection.minted,
    total: collection.totalSupply,
    timeLeft: collection.timeLeft,
    maxPerWallet: collection.maxPerWallet,
    contractAddress: collection.executionMode === "on_chain" ? (tonNftContract.address ?? "") : "",
    tonNftContract,
    onChainFulfillment,
    avatarText: collection.avatarText,
    websiteUrl: collection.websiteUrl,
    telegramUrl: collection.telegramUrl,
    previewImages: clone(collection.previewImages),
    salePhases,
    recentMints: clone(collection.activity),
    walletMintedCount,
    remainingPerWallet: Math.max(0, effectiveWalletLimit - walletMintedCount),
    stickerCount: Number(stickerPack?.stickerCount) || 0,
    stickerFormat: stickerPack?.format ? String(stickerPack.format) : null,
    isExperimental: collection.kind === "sbt",
  };
}

function buildManageCollection(collection, activePublishJob = null) {
  const stickerPack = collection?.options?.stickerPack && typeof collection.options.stickerPack === "object" && !Array.isArray(collection.options.stickerPack)
    ? collection.options.stickerPack
    : null;
  const draftConfig = getEffectiveDraftConfig(collection);
  const publishedConfig = getPublishedCollectionConfig(collection);
  const phaseSummary = publishedConfig ? summarizeSalePhases(publishedConfig, collection) : clone(collection.salePhases);
  const tonNftContract = buildTonNftContractSummary(collection);
  const onChainFulfillment = buildOnChainFulfillmentSummary(collection);
  const activePhaseName = phaseSummary.find((phase) => phase.status === "Active")?.name
    ?? phaseSummary.find((phase) => phase.status === "Upcoming")?.name
    ?? (collection.status === "Closed" ? "Mint Closed" : "Draft");

  return {
    id: collection.id,
    kind: collection.kind,
    executionMode: collection.executionMode,
    name: collection.name,
    symbol: collection.symbol,
    slug: collection.slug,
    status: collection.status,
    minted: collection.minted,
    total: collection.totalSupply,
    revenue: `${formatTon(collection.revenueTon)} TON`,
    holders: formatCompactNumber(collection.holders),
    activePhase: activePhaseName,
    avatarText: collection.avatarText,
    recentActivity: collection.activity.map((item) => `${item.wallet} ${item.id}`),
    salePhases: phaseSummary,
    allowlist: clone(collection.allowlist),
    draftConfig,
    publishedConfig,
    activePublishJob: buildPublishJob(activePublishJob),
    contractAddress: collection.executionMode === "on_chain" ? (tonNftContract.address ?? "") : "",
    tonNftContract,
    onChainFulfillment,
    configVersion: normalizeIntegerValue(collection.configVersion, 1, 1),
    publishedAt: collection.publishedAt ? new Date(collection.publishedAt).toISOString() : null,
    hasDraftChanges: !publishedConfig || !isSameCollectionConfig(draftConfig, publishedConfig),
    analytics: clone(collection.analytics),
    links: {
      mintPage: collection.mintPageUrl,
      shortLink: collection.shortLink,
      embedCode: collection.embedCode,
    },
    payouts: {
      available: `${formatTon(collection.availableTon)} TON`,
      total: `${formatTon(collection.revenueTon)} TON`,
      splits: clone(collection.payoutSplits),
    },
    stickerCount: Number(stickerPack?.stickerCount) || 0,
    stickerFormat: stickerPack?.format ? String(stickerPack.format) : null,
    isExperimental: collection.kind === "sbt",
  };
}

async function enrichCollectionDetailWithPreviewItems(detail, collectionId, sessionRecord = null) {
  const previewItems = await listCollectionPreviewItems(collectionId, 12);
  const stickerTemplateRecord = await getStickerTemplateRecordByCollectionId(collectionId, {
    includeAssets: true,
  });
  const latestStickerClaimRecord = sessionRecord?.telegramUserId && stickerTemplateRecord
    ? await prisma.stickerPackClaim.findFirst({
        where: {
          collectionId: String(collectionId),
          templateId: String(stickerTemplateRecord.id),
          userId: String(sessionRecord.telegramUserId),
        },
        orderBy: { updatedAt: "desc" },
      })
    : null;

  return {
    ...detail,
    previewItems,
    previewImages: previewItems.length > 0
      ? previewItems.map((item) => item.imageUrl).filter(Boolean)
      : detail.previewImages,
    stickerTemplate: buildStickerTemplate(stickerTemplateRecord),
    latestStickerClaim: buildStickerPackClaim(latestStickerClaimRecord),
    stickerClaimMode: getTelegramStickerClaimMode(),
  };
}

async function enrichManageCollectionWithPreviewItems(collection) {
  const previewItems = await listCollectionPreviewItems(collection.id, 12);
  const activePublishJob = await getActivePublishJobRecord(collection.id);
  const stickerTemplateRecord = await getStickerTemplateRecordByCollectionId(collection.id, {
    includeAssets: true,
  });
  const stickerClaims = stickerTemplateRecord
    ? await prisma.stickerPackClaim.findMany({
        where: {
          collectionId: String(collection.id),
          templateId: String(stickerTemplateRecord.id),
        },
        orderBy: { updatedAt: "desc" },
        take: 100,
      })
    : [];

  return {
    ...buildManageCollection(collection, activePublishJob),
    previewItems,
    stickerTemplate: buildStickerTemplate(stickerTemplateRecord),
    stickerClaims: stickerClaims.map((claim) => buildStickerPackClaim(claim)).filter(Boolean),
    stickerClaimMode: getTelegramStickerClaimMode(),
  };
}

const seedCollections = [
  createSeedCollection(
    {
      id: 1,
      slug: "ton-crystals",
      name: "TON Crystals",
      symbol: "TCRYS",
      creator: "CrystalDAO",
      verified: true,
      status: "Live",
      priceTon: 2.5,
      totalSupply: 5000,
      minted: 4200,
      revenueTon: 10500,
      description: "5,000 unique crystal artworks on TON. Holders access CrystalDAO governance and ecosystem airdrops.",
      contractAddress: "EQBvK7cA1w4n8xKfPq",
      options: { blindMint: true, revealLater: true, galleryMint: false },
      salePhases: [
        { id: "1-1", name: "OG Holders", status: "Ended", price: "1.5 TON", minted: 800 },
        { id: "1-2", name: "Allowlist", status: "Ended", price: "2 TON", minted: 1800 },
        { id: "1-3", name: "Public Sale", status: "Active", price: "2.5 TON", minted: 1600 },
      ],
      allowlist: [
        { address: "EQBvK...x4kF", limit: 3 },
        { address: "EQAkR...m3Rd", limit: 3 },
        { address: "EQCfN...p8Ln", limit: 2 },
      ],
      activity: [
        { wallet: "EQBv...x4kF", time: "2m", id: "#4201" },
        { wallet: "EQAk...m3Rd", time: "5m", id: "#4200" },
        { wallet: "EQCf...p8Ln", time: "8m", id: "#4199" },
        { wallet: "EQDr...w2Jk", time: "12m", id: "#4198" },
      ],
      analytics: {
        summary: [
          { label: "Minted", value: "4,200" },
          { label: "Revenue", value: "10.5K TON" },
          { label: "Avg Size", value: "1.8" },
          { label: "Wallets", value: "3,890" },
        ],
        velocity: [22, 31, 44, 58, 63, 71, 67, 74, 82, 86, 79, 73, 68, 64, 58, 54, 51, 49, 46, 41],
        funnel: [
          { label: "Views", value: "28.4K", percent: 100 },
          { label: "Connects", value: "8.2K", percent: 29 },
          { label: "Eligible", value: "5.1K", percent: 18 },
          { label: "Mints", value: "4.2K", percent: 15 },
        ],
      },
      payoutSplits: [
        { address: "EQBvK...x4kF", share: 80 },
        { address: "EQAkR...m3Rd", share: 20 },
      ],
    },
    0,
  ),
  createSeedCollection(
    {
      id: 2,
      slug: "geometric-apes",
      name: "Geometric Apes",
      symbol: "GAPE",
      creator: "ApeStudio",
      verified: true,
      status: "Sold Out",
      priceTon: 5,
      totalSupply: 3000,
      minted: 3000,
      revenueTon: 15000,
      description: "Geometric ape portraits built for premium collectors and studio collaborations on TON.",
      contractAddress: "EQAe9X2Gm5pL2xyCqZ",
      salePhases: [
        { id: "2-1", name: "Presale", status: "Ended", price: "4 TON", minted: 900 },
        { id: "2-2", name: "Public Sale", status: "Ended", price: "5 TON", minted: 2100 },
      ],
      allowlist: [
        { address: "EQP1...uP1q", limit: 2 },
        { address: "EQP2...uP2q", limit: 2 },
      ],
      activity: [
        { wallet: "EQSa...11Aa", time: "1h", id: "#3000" },
        { wallet: "EQTa...33Bb", time: "2h", id: "#2999" },
      ],
      analytics: {
        summary: [
          { label: "Minted", value: "3,000" },
          { label: "Revenue", value: "15K TON" },
          { label: "Avg Size", value: "1.5" },
          { label: "Wallets", value: "2,244" },
        ],
        velocity: [8, 12, 15, 18, 24, 29, 38, 49, 57, 63, 74, 88, 92, 84, 76, 67, 52, 40, 28, 16],
        funnel: [
          { label: "Views", value: "18.1K", percent: 100 },
          { label: "Connects", value: "6.4K", percent: 35 },
          { label: "Eligible", value: "3.5K", percent: 19 },
          { label: "Mints", value: "3K", percent: 17 },
        ],
      },
      payoutSplits: [
        { address: "EQSa...11Aa", share: 100 },
      ],
    },
    1,
  ),
  createSeedCollection(
    {
      id: 3,
      slug: "neon-dreams",
      name: "Neon Dreams",
      symbol: "NDRM",
      creator: "DreamLab",
      verified: false,
      status: "Live",
      priceTon: 1.8,
      totalSupply: 2000,
      minted: 890,
      revenueTon: 1602,
      description: "Cyber-futuristic collection with phased access and reveal-driven minting mechanics.",
      contractAddress: "EQDw88mQ3v4xZ2cLt1",
      salePhases: [
        { id: "3-1", name: "Allowlist", status: "Ended", price: "1.4 TON", minted: 240 },
        { id: "3-2", name: "Public Sale", status: "Active", price: "1.8 TON", minted: 650 },
      ],
      allowlist: [
        { address: "EQZZ...f6P1", limit: 2 },
      ],
      activity: [
        { wallet: "EQKa...44Lp", time: "4m", id: "#0890" },
        { wallet: "EQKb...55Lq", time: "9m", id: "#0889" },
      ],
      analytics: {
        summary: [
          { label: "Minted", value: "890" },
          { label: "Revenue", value: "1.6K TON" },
          { label: "Avg Size", value: "1.2" },
          { label: "Wallets", value: "711" },
        ],
        velocity: [6, 8, 10, 13, 15, 19, 18, 21, 24, 27, 30, 31, 29, 25, 22, 20, 18, 15, 13, 11],
        funnel: [
          { label: "Views", value: "9.4K", percent: 100 },
          { label: "Connects", value: "2.6K", percent: 28 },
          { label: "Eligible", value: "1.4K", percent: 15 },
          { label: "Mints", value: "890", percent: 9 },
        ],
      },
      payoutSplits: [
        { address: "EQKa...44Lp", share: 70 },
        { address: "EQKb...55Lq", share: 30 },
      ],
    },
    2,
  ),
  createSeedCollection(
    {
      id: 4,
      slug: "cosmic-voyage",
      name: "Cosmic Voyage",
      symbol: "VOY",
      creator: "SpaceDAO",
      verified: true,
      status: "Upcoming",
      priceTon: 3,
      totalSupply: 10000,
      minted: 0,
      revenueTon: 0,
      description: "Large-scale sci-fi collection preparing a staged TON launch with allowlist and public sale.",
      contractAddress: "EQAaC0sm1cVoy4ge22",
      timeLeft: "Starts in 2d 4h",
      salePhases: [
        { id: "4-1", name: "Allowlist", status: "Upcoming", price: "2.4 TON", minted: 0 },
        { id: "4-2", name: "Public Sale", status: "Upcoming", price: "3 TON", minted: 0 },
      ],
      allowlist: [],
      activity: [],
      analytics: {
        summary: [
          { label: "Minted", value: "0" },
          { label: "Revenue", value: "0 TON" },
          { label: "Avg Size", value: "0" },
          { label: "Wallets", value: "0" },
        ],
        velocity: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        funnel: [
          { label: "Views", value: "1.8K", percent: 100 },
          { label: "Connects", value: "320", percent: 18 },
          { label: "Eligible", value: "0", percent: 0 },
          { label: "Mints", value: "0", percent: 0 },
        ],
      },
      payoutSplits: [
        { address: "EQAa...oy22", share: 100 },
      ],
    },
    3,
  ),
  createSeedCollection(
    {
      id: 5,
      slug: "abstract-minds",
      name: "Abstract Minds",
      symbol: "MIND",
      creator: "MindDAO",
      verified: true,
      status: "Live",
      priceTon: 4.2,
      totalSupply: 2500,
      minted: 1500,
      revenueTon: 6300,
      description: "Abstract gradients and layered minds, optimized for TON marketplace metadata.",
      contractAddress: "EQMdA9bstr4ctM1nds",
      salePhases: [
        { id: "5-1", name: "Public Sale", status: "Active", price: "4.2 TON", minted: 1500 },
      ],
      allowlist: [],
      activity: [
        { wallet: "EQMn...42cA", time: "16m", id: "#1500" },
      ],
      analytics: {
        summary: [
          { label: "Minted", value: "1,500" },
          { label: "Revenue", value: "6.3K TON" },
          { label: "Avg Size", value: "1.4" },
          { label: "Wallets", value: "1,081" },
        ],
        velocity: [10, 12, 16, 18, 22, 24, 27, 33, 36, 39, 43, 45, 47, 44, 40, 35, 29, 22, 17, 12],
        funnel: [
          { label: "Views", value: "14.2K", percent: 100 },
          { label: "Connects", value: "4.1K", percent: 29 },
          { label: "Eligible", value: "2.1K", percent: 15 },
          { label: "Mints", value: "1.5K", percent: 11 },
        ],
      },
      payoutSplits: [
        { address: "EQMn...42cA", share: 60 },
        { address: "EQMn...52dB", share: 40 },
      ],
    },
    4,
  ),
  createSeedCollection(
    {
      id: 6,
      slug: "pixel-robots",
      name: "Pixel Robots",
      symbol: "PROBO",
      creator: "RoboArt",
      verified: false,
      status: "Live",
      priceTon: 0.5,
      totalSupply: 10000,
      minted: 7800,
      revenueTon: 3900,
      description: "High-volume mint with low price, collectible pixel robot characters and fast public sale.",
      contractAddress: "EQPr0b0tPxlMint77",
      salePhases: [
        { id: "6-1", name: "Public Sale", status: "Active", price: "0.5 TON", minted: 7800 },
      ],
      allowlist: [],
      activity: [
        { wallet: "EQRo...99RA", time: "1m", id: "#7800" },
      ],
      analytics: {
        summary: [
          { label: "Minted", value: "7,800" },
          { label: "Revenue", value: "3.9K TON" },
          { label: "Avg Size", value: "2.3" },
          { label: "Wallets", value: "3,352" },
        ],
        velocity: [19, 24, 29, 34, 41, 47, 52, 59, 63, 68, 71, 75, 78, 73, 69, 62, 56, 48, 39, 28],
        funnel: [
          { label: "Views", value: "34.8K", percent: 100 },
          { label: "Connects", value: "11.1K", percent: 32 },
          { label: "Eligible", value: "8.5K", percent: 24 },
          { label: "Mints", value: "7.8K", percent: 22 },
        ],
      },
      payoutSplits: [
        { address: "EQRo...99RA", share: 100 },
      ],
    },
    5,
  ),
  createSeedCollection(
    {
      id: 7,
      slug: "color-splash",
      name: "Color Splash",
      symbol: "SPLSH",
      creator: "ArtHouse",
      verified: true,
      status: "Live",
      priceTon: 1.2,
      totalSupply: 1000,
      minted: 600,
      revenueTon: 720,
      description: "Painterly abstract collection aimed at community drops and brand collabs.",
      contractAddress: "EQClr5pl45hC0ll7",
      salePhases: [
        { id: "7-1", name: "Public Sale", status: "Active", price: "1.2 TON", minted: 600 },
      ],
      allowlist: [],
      activity: [
        { wallet: "EQCs...77AA", time: "11m", id: "#0600" },
      ],
      analytics: {
        summary: [
          { label: "Minted", value: "600" },
          { label: "Revenue", value: "720 TON" },
          { label: "Avg Size", value: "1.1" },
          { label: "Wallets", value: "544" },
        ],
        velocity: [4, 6, 9, 11, 14, 16, 17, 19, 21, 24, 22, 20, 18, 16, 14, 13, 11, 9, 7, 5],
        funnel: [
          { label: "Views", value: "5.8K", percent: 100 },
          { label: "Connects", value: "1.7K", percent: 29 },
          { label: "Eligible", value: "920", percent: 16 },
          { label: "Mints", value: "600", percent: 10 },
        ],
      },
      payoutSplits: [
        { address: "EQCs...77AA", share: 100 },
      ],
    },
    6,
  ),
  createSeedCollection(
    {
      id: 8,
      slug: "ton-diamonds",
      name: "TON Diamonds",
      symbol: "DMD",
      creator: "DiamondDAO",
      verified: true,
      status: "Sold Out",
      priceTon: 10,
      totalSupply: 500,
      minted: 500,
      revenueTon: 5000,
      description: "Tight supply premium mint designed around exclusivity and sold-out launch mechanics.",
      contractAddress: "EQD14m0ndsMain55",
      salePhases: [
        { id: "8-1", name: "Public Sale", status: "Ended", price: "10 TON", minted: 500 },
      ],
      allowlist: [],
      activity: [
        { wallet: "EQDi...00AA", time: "3h", id: "#0500" },
      ],
      analytics: {
        summary: [
          { label: "Minted", value: "500" },
          { label: "Revenue", value: "5K TON" },
          { label: "Avg Size", value: "1.0" },
          { label: "Wallets", value: "500" },
        ],
        velocity: [0, 0, 4, 8, 12, 18, 26, 39, 56, 72, 81, 90, 84, 66, 48, 29, 17, 9, 4, 1],
        funnel: [
          { label: "Views", value: "7.2K", percent: 100 },
          { label: "Connects", value: "1.1K", percent: 15 },
          { label: "Eligible", value: "650", percent: 9 },
          { label: "Mints", value: "500", percent: 7 },
        ],
      },
      payoutSplits: [
        { address: "EQDi...00AA", share: 100 },
      ],
    },
    7,
  ),
  createSeedCollection(
    {
      id: 9,
      slug: "eat-shit-laugh",
      kind: "sticker_pack",
      executionMode: "simulation",
      name: "Eat. Shit. Laugh.",
      symbol: "ESL",
      creator: "MemeKitchen",
      verified: false,
      status: "Live",
      priceTon: 1.1,
      totalSupply: 2500,
      minted: 820,
      revenueTon: 902,
      description: "Animated meme sticker pack collectible. Mint once, then claim your own Telegram sticker pack copy through OnMint Bot.",
      contractAddress: "EQMockStickerClaim9",
      websiteUrl: "https://onmint.app/stickers/eat-shit-laugh",
      telegramUrl: "https://t.me/onmintbot",
      salePhases: [
        { id: "9-1", name: "Sticker Launch", status: "Active", price: "1.1 TON", minted: 820 },
      ],
      allowlist: [],
      activity: [
        { wallet: "EQSt...11AA", time: "7m", id: "#0820" },
      ],
      analytics: {
        summary: [
          { label: "Minted", value: "820" },
          { label: "Revenue", value: "902 TON" },
          { label: "Avg Size", value: "1.0" },
          { label: "Wallets", value: "820" },
        ],
        velocity: [2, 4, 6, 9, 12, 14, 17, 20, 24, 27, 29, 32, 30, 28, 25, 19, 14, 11, 8, 5],
        funnel: [
          { label: "Views", value: "6.1K", percent: 100 },
          { label: "Connects", value: "1.9K", percent: 31 },
          { label: "Eligible", value: "1.1K", percent: 18 },
          { label: "Mints", value: "820", percent: 13 },
        ],
      },
      options: {
        stickerPack: {
          format: "webm",
          stickerCount: 12,
        },
      },
      payoutSplits: [
        { address: "EQSt...11AA", share: 100 },
      ],
    },
    1,
  ),
  createSeedCollection(
    {
      id: 10,
      slug: "attendance-badges",
      kind: "sbt",
      executionMode: "simulation",
      name: "Attendance Badges",
      symbol: "ATND",
      creator: "OnMint Studio",
      verified: false,
      status: "Upcoming",
      priceTon: 0.2,
      totalSupply: 10000,
      minted: 0,
      revenueTon: 0,
      description: "Experimental non-transferable proof-style collectibles for community attendance and gated drops.",
      contractAddress: "EQSbtPreview10",
      websiteUrl: "https://onmint.app/sbt/attendance-badges",
      telegramUrl: "https://t.me/onmintbot",
      timeLeft: "Experimental draft",
      salePhases: [
        { id: "10-1", name: "Experimental Claim", status: "Upcoming", price: "0.2 TON", minted: 0 },
      ],
      allowlist: [],
      activity: [],
      analytics: {
        summary: [
          { label: "Minted", value: "0" },
          { label: "Revenue", value: "0 TON" },
          { label: "Avg Size", value: "0" },
          { label: "Wallets", value: "0" },
        ],
        velocity: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        funnel: [
          { label: "Views", value: "900", percent: 100 },
          { label: "Connects", value: "0", percent: 0 },
          { label: "Eligible", value: "0", percent: 0 },
          { label: "Mints", value: "0", percent: 0 },
        ],
      },
      options: {
        sbtExperimental: true,
        nonTransferable: true,
      },
      payoutSplits: [
        { address: "EQSbt...10AA", share: 100 },
      ],
    },
    2,
  ),
];

const defaultSessionState = {
  connected: false,
  walletName: null,
  walletAddress: null,
  walletAddressRaw: null,
  walletAppName: null,
  walletChain: null,
  isWalletVerified: false,
  walletVerifiedAt: null,
  walletPublicKey: null,
  walletProofPayload: null,
  walletProofIssuedAt: null,
};

function createSessionRecord(sessionId = randomUUID()) {
  const now = new Date();

  return {
    id: sessionId,
    ...defaultSessionState,
    role: "guest",
    authMethod: "guest",
    telegramUserId: null,
    isTelegramAuthenticated: false,
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeTelegramUser(user) {
  if (!user || typeof user !== "object") {
    return null;
  }

  const telegramId = Number(user.id);

  if (!Number.isInteger(telegramId) || telegramId <= 0) {
    return null;
  }

  const firstName = String(user.first_name ?? "").trim();

  if (!firstName) {
    return null;
  }

  return {
    id: telegramId,
    first_name: firstName,
    last_name: String(user.last_name ?? "").trim() || undefined,
    username: String(user.username ?? "").trim() || undefined,
    language_code: String(user.language_code ?? "").trim() || undefined,
    photo_url: String(user.photo_url ?? "").trim() || undefined,
  };
}

function buildTelegramUserProfile(userRecord) {
  if (!userRecord) {
    return null;
  }

  return {
    id: Number(userRecord.telegramId),
    first_name: userRecord.firstName,
    last_name: userRecord.lastName || undefined,
    username: userRecord.username || undefined,
    language_code: userRecord.languageCode || undefined,
    photo_url: userRecord.photoUrl || undefined,
  };
}

function buildPublicUser(userRecord) {
  if (!userRecord) {
    return null;
  }

  return {
    id: userRecord.id,
    telegramId: Number(userRecord.telegramId),
    role: userRecord.role,
    displayName: userRecord.username ? `@${userRecord.username}` : userRecord.firstName,
    telegramUser: buildTelegramUserProfile(userRecord),
    createdAt: userRecord.createdAt.toISOString(),
    updatedAt: userRecord.updatedAt.toISOString(),
    lastSeenAt: userRecord.lastSeenAt.toISOString(),
  };
}

function buildPublicSession(sessionRecord) {
  const userRecord = sessionRecord?.user ?? null;

  return {
    id: sessionRecord.id,
    connected: sessionRecord.connected,
    walletName: sessionRecord.walletName,
    walletAddress: sessionRecord.walletAddress,
    walletAddressRaw: sessionRecord.walletAddressRaw,
    walletAppName: sessionRecord.walletAppName,
    walletChain: sessionRecord.walletChain,
    isWalletVerified: sessionRecord.isWalletVerified,
    walletVerifiedAt: sessionRecord.walletVerifiedAt ? sessionRecord.walletVerifiedAt.toISOString() : null,
    role: sessionRecord.role,
    authMethod: sessionRecord.authMethod,
    isTelegramAuthenticated: sessionRecord.isTelegramAuthenticated,
    telegramUser: buildTelegramUserProfile(userRecord),
    user: buildPublicUser(userRecord),
  };
}

function normalizeWalletConnection(payload) {
  if (!payload || typeof payload !== "object") {
    const error = new Error("Wallet payload is required");
    error.statusCode = 400;
    throw error;
  }

  const walletAddress = String(payload.walletAddress ?? "").trim();

  if (!walletAddress) {
    const error = new Error("Wallet address is required");
    error.statusCode = 400;
    throw error;
  }

  const walletName = [payload.walletName, payload.walletAppName]
    .map((value) => String(value ?? "").trim())
    .find(Boolean) ?? "TON Wallet";

  return {
    walletName,
    walletAddress,
    walletAddressRaw: String(payload.walletAddressRaw ?? "").trim() || null,
    walletAppName: String(payload.walletAppName ?? "").trim() || null,
    walletChain: String(payload.walletChain ?? "").trim() || null,
  };
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function getPrismaErrorCode(error) {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return null;
  }

  const code = error.code;
  return typeof code === "string" ? code : null;
}

function getPrismaErrorTargets(error) {
  if (!error || typeof error !== "object" || !("meta" in error)) {
    return [];
  }

  const target = error.meta?.target;

  if (Array.isArray(target)) {
    return target.map((value) => String(value));
  }

  if (typeof target === "string") {
    return [target];
  }

  return [];
}

function isUniqueConstraintError(error, fieldName) {
  if (getPrismaErrorCode(error) !== "P2002") {
    return false;
  }

  if (!fieldName) {
    return true;
  }

  const targets = getPrismaErrorTargets(error);
  return targets.length === 0 || targets.includes(fieldName);
}

function isRetryableTransactionError(error) {
  if (getPrismaErrorCode(error) === "P2034") {
    return true;
  }

  const message = error instanceof Error ? error.message : String(error ?? "");
  return /deadlock detected|could not serialize access/i.test(message);
}

async function runTransactionWithRetry(action, maxAttempts = 3) {
  let attempt = 0;

  while (attempt < maxAttempts) {
    try {
      return await action();
    } catch (error) {
      attempt += 1;

      if (!isRetryableTransactionError(error) || attempt >= maxAttempts) {
        throw error;
      }
    }
  }

  throw createHttpError(500, "Transaction retry limit reached");
}

function deriveSessionAccess(sessionRecord, userRecord = sessionRecord?.user ?? null) {
  if (sessionRecord?.telegramUserId) {
    return {
      role: userRecord?.role ?? "user",
      authMethod: "telegram",
      isTelegramAuthenticated: true,
    };
  }

  if (sessionRecord?.isWalletVerified) {
    return {
      role: "user",
      authMethod: "wallet",
      isTelegramAuthenticated: false,
    };
  }

  return {
    role: "guest",
    authMethod: "guest",
    isTelegramAuthenticated: false,
  };
}

function isAuthenticatedSession(sessionRecord) {
  return Boolean(sessionRecord && sessionRecord.role && sessionRecord.role !== "guest");
}

function isAdminSession(sessionRecord) {
  return sessionRecord?.role === "admin";
}

function getSessionOwnerCandidates(sessionRecord) {
  const candidates = new Set();

  if (sessionRecord?.telegramUserId) {
    candidates.add(String(sessionRecord.telegramUserId));
  }

  if (sessionRecord?.walletAddressRaw) {
    candidates.add(String(sessionRecord.walletAddressRaw));
  }

  if (sessionRecord?.walletAddress) {
    candidates.add(String(sessionRecord.walletAddress));
  }

  return candidates;
}

function assertAuthenticatedSession(sessionRecord, message = "Authentication is required") {
  if (!isAuthenticatedSession(sessionRecord)) {
    throw createHttpError(401, message);
  }
}

function canManageCollection(sessionRecord, collection) {
  if (!sessionRecord || !collection) {
    return false;
  }

  if (isAdminSession(sessionRecord)) {
    return true;
  }

  if (sessionRecord.telegramUserId && collection.ownerUserId && sessionRecord.telegramUserId === collection.ownerUserId) {
    return true;
  }

  if (!sessionRecord.isWalletVerified) {
    return false;
  }

  const ownerCandidates = getSessionOwnerCandidates(sessionRecord);
  return ownerCandidates.has(String(collection.ownerAddress));
}

function assertCollectionAccess(sessionRecord, collection, message = "You do not have access to this collection") {
  assertAuthenticatedSession(sessionRecord, "Authentication is required to access this collection");

  if (!canManageCollection(sessionRecord, collection)) {
    throw createHttpError(403, message);
  }
}

function getUploadOwnerIdentity(sessionRecord) {
  return {
    ownerUserId: sessionRecord?.telegramUserId ?? null,
    ownerWalletAddress: sessionRecord?.walletAddressRaw ?? sessionRecord?.walletAddress ?? null,
  };
}

function canAccessDetachedAsset(sessionRecord, asset) {
  if (!sessionRecord || !asset) {
    return false;
  }

  if (isAdminSession(sessionRecord)) {
    return true;
  }

  if (asset.ownerUserId && sessionRecord.telegramUserId === asset.ownerUserId) {
    return true;
  }

  if (!asset.ownerWalletAddress) {
    return false;
  }

  const ownerCandidates = getSessionOwnerCandidates(sessionRecord);
  return ownerCandidates.has(String(asset.ownerWalletAddress));
}

async function assertSourceAssetAccess(sessionRecord, asset, message = "You do not have access to this upload") {
  assertAuthenticatedSession(sessionRecord, "Authentication is required to access uploads");

  if (asset.collectionId) {
    const collection = await findCollection(asset.collectionId);
    assertCollectionAccess(sessionRecord, collection, message);
    return collection;
  }

  if (!canAccessDetachedAsset(sessionRecord, asset)) {
    throw createHttpError(403, message);
  }

  return null;
}

function canAccessDetachedImportJob(sessionRecord, importJob) {
  if (!sessionRecord || !importJob) {
    return false;
  }

  if (isAdminSession(sessionRecord)) {
    return true;
  }

  if (importJob.ownerUserId && sessionRecord.telegramUserId === importJob.ownerUserId) {
    return true;
  }

  if (!importJob.ownerWalletAddress) {
    return false;
  }

  const ownerCandidates = getSessionOwnerCandidates(sessionRecord);
  return ownerCandidates.has(String(importJob.ownerWalletAddress));
}

async function assertImportJobAccess(sessionRecord, importJob, message = "You do not have access to this import job") {
  assertAuthenticatedSession(sessionRecord, "Authentication is required to access import jobs");

  if (importJob.collectionId) {
    const collection = await findCollection(importJob.collectionId);
    assertCollectionAccess(sessionRecord, collection, message);
    return collection;
  }

  if (!canAccessDetachedImportJob(sessionRecord, importJob)) {
    throw createHttpError(403, message);
  }

  return null;
}

async function getActivePublishJobRecord(collectionId) {
  return prisma.publishJob.findFirst({
    where: {
      collectionId: String(collectionId),
      status: {
        in: ["pending", "running"],
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

async function getPublishJobRecordWithCollection(jobId) {
  const publishJobRecord = await prisma.publishJob.findUnique({
    where: { id: String(jobId) },
    include: {
      collection: true,
    },
  });

  if (!publishJobRecord) {
    throw createHttpError(404, "Publish job not found");
  }

  return publishJobRecord;
}

async function assertPublishJobAccess(sessionRecord, publishJobRecord, message = "You do not have access to this publish job") {
  const collection = publishJobRecord?.collection
    ? buildPersistedCollection(publishJobRecord.collection)
    : await findCollection(publishJobRecord.collectionId);
  assertCollectionAccess(sessionRecord, collection, message);
  return collection;
}

function getSessionRecency(sessionRecord) {
  const updatedAt = sessionRecord?.updatedAt instanceof Date ? sessionRecord.updatedAt.getTime() : Date.parse(String(sessionRecord?.updatedAt || ""));
  return Number.isFinite(updatedAt) ? updatedAt : 0;
}

function getSessionStrength(sessionRecord) {
  let score = 0;

  if (sessionRecord?.isWalletVerified) {
    score += 1000;
  }

  if (sessionRecord?.connected) {
    score += 100;
  }

  if (sessionRecord?.isTelegramAuthenticated) {
    score += 10;
  }

  if (sessionRecord?.walletAddressRaw || sessionRecord?.walletAddress) {
    score += 1;
  }

  return score;
}

function chooseCanonicalSession(candidates) {
  return candidates.reduce((best, current) => {
    if (!best) {
      return current;
    }

    const bestStrength = getSessionStrength(best);
    const currentStrength = getSessionStrength(current);

    if (currentStrength !== bestStrength) {
      return currentStrength > bestStrength ? current : best;
    }

    return getSessionRecency(current) > getSessionRecency(best) ? current : best;
  }, null);
}

function shouldMergeWalletState(sourceSession, targetSession) {
  if (!sourceSession?.connected) {
    return false;
  }

  if (!targetSession?.connected) {
    return true;
  }

  if (sourceSession.isWalletVerified !== targetSession.isWalletVerified) {
    return Boolean(sourceSession.isWalletVerified);
  }

  const sourceVerifiedAt = sourceSession.walletVerifiedAt instanceof Date ? sourceSession.walletVerifiedAt.getTime() : Date.parse(String(sourceSession.walletVerifiedAt || ""));
  const targetVerifiedAt = targetSession.walletVerifiedAt instanceof Date ? targetSession.walletVerifiedAt.getTime() : Date.parse(String(targetSession.walletVerifiedAt || ""));

  if (Number.isFinite(sourceVerifiedAt) || Number.isFinite(targetVerifiedAt)) {
    return (Number.isFinite(sourceVerifiedAt) ? sourceVerifiedAt : 0) > (Number.isFinite(targetVerifiedAt) ? targetVerifiedAt : 0);
  }

  return getSessionRecency(sourceSession) > getSessionRecency(targetSession);
}

function buildWalletMergeData(sourceSession) {
  return {
    connected: sourceSession.connected,
    walletName: sourceSession.walletName,
    walletAddress: sourceSession.walletAddress,
    walletAddressRaw: sourceSession.walletAddressRaw,
    walletAppName: sourceSession.walletAppName,
    walletChain: sourceSession.walletChain,
    isWalletVerified: sourceSession.isWalletVerified,
    walletVerifiedAt: sourceSession.walletVerifiedAt,
    walletPublicKey: sourceSession.walletPublicKey,
  };
}

async function reconcileTelegramSession(sessionRecord, userRecord) {
  const relatedSessions = await prisma.session.findMany({
    where: {
      telegramUserId: userRecord.id,
      NOT: { id: sessionRecord.id },
    },
    include: { user: true },
    orderBy: { updatedAt: "desc" },
  });

  const candidates = [sessionRecord, ...relatedSessions];
  const canonicalCandidate = chooseCanonicalSession(candidates);

  let canonicalSession = await prisma.session.update({
    where: { id: canonicalCandidate.id },
    data: {
      telegramUserId: userRecord.id,
      ...deriveSessionAccess(
        {
          telegramUserId: userRecord.id,
          isWalletVerified: canonicalCandidate.isWalletVerified,
        },
        userRecord,
      ),
    },
    include: { user: true },
  });

  for (const candidate of candidates) {
    if (candidate.id === canonicalSession.id) {
      continue;
    }

    if (shouldMergeWalletState(candidate, canonicalSession)) {
      canonicalSession = await prisma.session.update({
        where: { id: canonicalSession.id },
        data: {
          ...buildWalletMergeData(candidate),
          ...deriveSessionAccess(
            {
              telegramUserId: userRecord.id,
              isWalletVerified: candidate.isWalletVerified,
            },
            userRecord,
          ),
        },
        include: { user: true },
      });
    }

    await prisma.session.delete({
      where: { id: candidate.id },
    });
  }

  return canonicalSession;
}

function normalizeCollectionJson(value, fallback) {
  if (value === null || value === undefined) {
    return clone(fallback);
  }

  return clone(value);
}

function buildSourceAsset(record) {
  if (!record) {
    return null;
  }

  return {
    id: String(record.id),
    collectionId: record.collectionId ?? null,
    ownerUserId: record.ownerUserId ?? null,
    ownerWalletAddress: record.ownerWalletAddress ?? null,
    kind: String(record.kind),
    provider: String(record.provider),
    originalName: record.originalName,
    storageKey: record.storageKey,
    contentType: record.contentType,
    sizeBytes: normalizeIntegerValue(record.sizeBytes, 0, 0),
    checksumSha256: record.checksumSha256 ?? null,
    metadata: normalizeCollectionJson(record.metadata, {}),
    status: String(record.status),
    uploadedAt: record.uploadedAt ? new Date(record.uploadedAt).toISOString() : null,
    completedAt: record.completedAt ? new Date(record.completedAt).toISOString() : null,
    createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : null,
    updatedAt: record.updatedAt ? new Date(record.updatedAt).toISOString() : null,
  };
}

function buildImportJob(record) {
  if (!record) {
    return null;
  }

  return {
    id: String(record.id),
    collectionId: record.collectionId ?? null,
    ownerUserId: record.ownerUserId ?? null,
    ownerWalletAddress: record.ownerWalletAddress ?? null,
    mode: String(record.mode),
    status: String(record.status),
    progress: normalizeIntegerValue(record.progress, 0, 0),
    inputAssetId: record.inputAssetId ?? null,
    resultSummary: normalizeCollectionJson(record.resultSummary, {}),
    error: record.error ?? null,
    createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : null,
    startedAt: record.startedAt ? new Date(record.startedAt).toISOString() : null,
    finishedAt: record.finishedAt ? new Date(record.finishedAt).toISOString() : null,
    updatedAt: record.updatedAt ? new Date(record.updatedAt).toISOString() : null,
  };
}

function buildPublishJob(record) {
  if (!record) {
    return null;
  }

  return {
    id: String(record.id),
    collectionId: String(record.collectionId ?? "").trim(),
    ownerUserId: record.ownerUserId ?? null,
    ownerWalletAddress: record.ownerWalletAddress ?? null,
    status: String(record.status),
    progress: normalizeIntegerValue(record.progress, 0, 0),
    expectedVersion: normalizeIntegerValue(record.expectedVersion, 1, 1),
    resultSummary: normalizeCollectionJson(record.resultSummary, {}),
    error: record.error ?? null,
    createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : null,
    startedAt: record.startedAt ? new Date(record.startedAt).toISOString() : null,
    finishedAt: record.finishedAt ? new Date(record.finishedAt).toISOString() : null,
    updatedAt: record.updatedAt ? new Date(record.updatedAt).toISOString() : null,
  };
}

function normalizeImportJobMode(mode) {
  return String(mode ?? "").trim() === "generate" ? "generate" : "upload";
}

function getImportJobManifest(importJobRecord) {
  const manifest = importJobRecord?.resultSummary?.manifest;
  return manifest && typeof manifest === "object" ? manifest : null;
}

function getGenerateImportTraits(importJobRecord) {
  const traits = importJobRecord?.resultSummary?.traits;
  return Array.isArray(traits) ? clone(traits) : [];
}

function getImportJobMaxUniqueCombinations(importJobRecord) {
  const rawValue = Number(importJobRecord?.resultSummary?.maxUniqueCombinations);
  return Number.isFinite(rawValue) && rawValue > 0 ? Math.floor(rawValue) : null;
}

function normalizeGeneratorTraitKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function buildGeneratorVariantLookup(sourceTraits) {
  const lookup = new Map();

  for (const group of Array.isArray(sourceTraits) ? sourceTraits : []) {
    const groupKeys = [
      normalizeGeneratorTraitKey(group?.id),
      normalizeGeneratorTraitKey(group?.name),
    ].filter(Boolean);

    for (const variant of Array.isArray(group?.variants) ? group.variants : []) {
      const variantKeys = [
        normalizeGeneratorTraitKey(variant?.id),
        normalizeGeneratorTraitKey(variant?.name),
        normalizeGeneratorTraitKey(variant?.value),
      ].filter(Boolean);

      for (const groupKey of groupKeys) {
        for (const variantKey of variantKeys) {
          lookup.set(`${groupKey}::${variantKey}`, {
            entryPath: normalizeOptionalString(variant?.entryPath),
            name: normalizeTextValue(variant?.name),
            value: normalizeTextValue(variant?.value, normalizeTextValue(variant?.name)),
          });
        }
      }
    }
  }

  return lookup;
}

function expandGeneratorVariants(group, variantLookup) {
  const groupKeys = [
    normalizeGeneratorTraitKey(group?.id),
    normalizeGeneratorTraitKey(group?.name),
  ].filter(Boolean);
  const resolvedVariants = [];

  for (const variant of Array.isArray(group?.variants) ? group.variants : []) {
    const variantKeys = [
      normalizeGeneratorTraitKey(variant?.id),
      normalizeGeneratorTraitKey(variant?.name),
      normalizeGeneratorTraitKey(variant?.value),
    ].filter(Boolean);
    let sourceVariant = null;

    for (const groupKey of groupKeys) {
      for (const variantKey of variantKeys) {
        const candidate = variantLookup.get(`${groupKey}::${variantKey}`);

        if (candidate) {
          sourceVariant = candidate;
          break;
        }
      }

      if (sourceVariant) {
        break;
      }
    }

    if (!sourceVariant?.entryPath) {
      continue;
    }

    resolvedVariants.push({
      id: normalizeTextValue(variant?.id, `${group.id}-variant-${resolvedVariants.length + 1}`),
      name: normalizeTextValue(variant?.name, sourceVariant.name),
      value: normalizeTextValue(variant?.value, sourceVariant.value),
      weight: Math.max(0, Number(variant?.weight ?? 1) || 0),
      entryPath: sourceVariant.entryPath,
    });
  }

  if (group?.required === false) {
    resolvedVariants.unshift({
      id: `${normalizeTextValue(group?.id, "trait")}-none`,
      name: "None",
      value: "None",
      weight: 1,
      entryPath: null,
    });
  }

  return resolvedVariants;
}

function getGeneratorCombinationCapacity(traits, sourceTraits) {
  const variantLookup = buildGeneratorVariantLookup(sourceTraits);

  return traits.reduce((total, group) => {
    const nextTotal = total * Math.max(1, expandGeneratorVariants(group, variantLookup).length);
    return Number.isSafeInteger(nextTotal) ? nextTotal : Number.MAX_SAFE_INTEGER;
  }, 1);
}

function buildGeneratedCollectionItems(config, sourceTraits, totalSupply) {
  const variantLookup = buildGeneratorVariantLookup(sourceTraits);
  const generationGroups = config.traits
    .map((group, groupIndex) => ({
      id: normalizeTextValue(group?.id, `trait-group-${groupIndex + 1}`),
      name: normalizeTextValue(group?.name, `Trait ${groupIndex + 1}`),
      variants: expandGeneratorVariants(group, variantLookup),
    }))
    .filter((group) => group.variants.length > 0);

  if (generationGroups.length === 0) {
    throw createHttpError(400, "Generator publish requires at least one trait group with imported layer assets");
  }

  const capacity = generationGroups.reduce((total, group) => {
    const nextTotal = total * Math.max(1, group.variants.length);
    return Number.isSafeInteger(nextTotal) ? nextTotal : Number.MAX_SAFE_INTEGER;
  }, 1);

  if (totalSupply > capacity) {
    throw createHttpError(400, `Generator config can only produce ${capacity} unique NFT combinations`);
  }

  const items = [];

  for (let tokenIndex = 0; tokenIndex < totalSupply; tokenIndex += 1) {
    let remainder = tokenIndex;
    const selectedVariants = generationGroups.map((group) => {
      const variantsLength = Math.max(1, group.variants.length);
      const variantIndex = remainder % variantsLength;
      remainder = Math.floor(remainder / variantsLength);
      return {
        groupId: group.id,
        groupName: group.name,
        ...group.variants[variantIndex],
      };
    });
    const attributes = selectedVariants
      .filter((variant) => variant.entryPath)
      .map((variant) => ({
        trait_type: variant.groupName,
        value: variant.value,
      }));
    const renderLayers = selectedVariants
      .filter((variant) => variant.entryPath)
      .map((variant) => ({
        groupId: variant.groupId,
        groupName: variant.groupName,
        variantId: variant.id,
        variantName: variant.name,
        entryPath: variant.entryPath,
      }));

    items.push({
      tokenIndex,
      baseName: `token-${tokenIndex + 1}`,
      itemName: `${config.name} #${tokenIndex + 1}`,
      sourceImagePath: `generated/token-${tokenIndex + 1}.svg`,
      sourceMetadataPath: `generated/token-${tokenIndex + 1}.json`,
      attributes,
      metadata: {
        name: `${config.name} #${tokenIndex + 1}`,
        description: config.description,
        symbol: config.symbol,
        preview: false,
        attributes,
        renderLayers,
      },
      renderLayers,
    });
  }

  return {
    items,
    capacity,
  };
}

async function prepareGeneratedCollectionArtifacts(importJobRecord, config, previewLimit = 12) {
  const sourceArchive = await getImportJobSourceArchive(importJobRecord);
  const sourceTraits = getGenerateImportTraits(importJobRecord);
  const generated = buildGeneratedCollectionItems(config, sourceTraits, config.totalSupply);
  const archivePath = resolveStoragePath(sourceArchive.storageKey);
  const preparedPreviewAssets = [];

  for (const item of generated.items.slice(0, previewLimit)) {
    const previewAssetId = randomUUID();
    const previewStorageKey = createStorageKey({
      assetId: previewAssetId,
      kind: "preview",
      originalName: `${item.baseName}.svg`,
    });
    const svgBuffer = await renderGeneratePreviewSvg(archivePath, item.renderLayers);
    const storedPreview = await writeBufferToStorage(svgBuffer, previewStorageKey, {
      maxBytes: getUploadKindConstraints("preview").maxBytes,
    });

    preparedPreviewAssets.push({
      tokenIndex: item.tokenIndex,
      previewAssetId,
      previewStorageKey,
      originalName: `${item.baseName}.svg`,
      contentType: "image/svg+xml",
      sizeBytes: storedPreview.sizeBytes,
      checksumSha256: storedPreview.checksumSha256,
    });
  }

  return {
    generatedItems: generated.items,
    capacity: generated.capacity,
    previewAssets: preparedPreviewAssets,
    sourceArchiveId: sourceArchive.id,
  };
}

async function replaceCollectionGeneratedItems(tx, collectionId, importJobRecord, artifacts) {
  const previousDraftItems = await tx.nftItemDraft.findMany({
    where: { importJobId: importJobRecord.id },
    select: {
      previewAssetId: true,
    },
  });
  const previousPreviewAssetIds = previousDraftItems
    .map((item) => item.previewAssetId)
    .filter(Boolean);
  const previousPreviewAssets = previousPreviewAssetIds.length > 0
    ? await tx.sourceAsset.findMany({
        where: {
          id: { in: previousPreviewAssetIds },
        },
      })
    : [];
  const previewAssetByTokenIndex = new Map(artifacts.previewAssets.map((asset) => [asset.tokenIndex, asset]));
  const previewImageUrls = artifacts.previewAssets
    .map((asset) => buildSourceAssetContentUrl(asset.previewAssetId))
    .slice(0, 12);

  await tx.importJob.update({
    where: { id: importJobRecord.id },
    data: {
      collectionId,
    },
  });

  if (artifacts.sourceArchiveId) {
    await tx.sourceAsset.update({
      where: { id: artifacts.sourceArchiveId },
      data: {
        collectionId,
      },
    });
  }

  await tx.nftItemDraft.deleteMany({
    where: { importJobId: importJobRecord.id },
  });

  if (previousPreviewAssetIds.length > 0) {
    await tx.sourceAsset.deleteMany({
      where: {
        id: { in: previousPreviewAssetIds },
      },
    });
  }

  if (artifacts.previewAssets.length > 0) {
    await tx.sourceAsset.createMany({
      data: artifacts.previewAssets.map((asset) => ({
        id: asset.previewAssetId,
        collectionId,
        ownerUserId: importJobRecord.ownerUserId,
        ownerWalletAddress: importJobRecord.ownerWalletAddress,
        kind: "preview",
        provider: getStorageProvider(),
        originalName: asset.originalName,
        storageKey: asset.previewStorageKey,
        contentType: asset.contentType,
        sizeBytes: asset.sizeBytes,
        checksumSha256: asset.checksumSha256,
        metadata: {
          importJobId: importJobRecord.id,
          tokenIndex: asset.tokenIndex,
          generated: true,
        },
        status: "ready",
        uploadedAt: new Date(),
        completedAt: new Date(),
      })),
    });
  }

  if (artifacts.generatedItems.length > 0) {
    await tx.nftItemDraft.createMany({
      data: artifacts.generatedItems.map((item) => ({
        id: randomUUID(),
        collectionId,
        importJobId: importJobRecord.id,
        previewAssetId: previewAssetByTokenIndex.get(item.tokenIndex)?.previewAssetId ?? null,
        tokenIndex: item.tokenIndex,
        baseName: item.baseName,
        itemName: item.itemName,
        sourceImagePath: item.sourceImagePath,
        sourceMetadataPath: item.sourceMetadataPath,
        attributes: clone(item.attributes),
        metadata: clone(item.metadata),
      })),
    });
  }

  const updatedRecord = await tx.collection.update({
    where: { id: collectionId },
    data: previewImageUrls.length > 0
      ? {
          cardImage: previewImageUrls[0],
          bannerImage: previewImageUrls[0],
          previewImages: clone(previewImageUrls),
        }
      : {},
  });

  return {
    updatedRecord,
    previousPreviewStorageKeys: previousPreviewAssets.map((asset) => asset.storageKey),
  };
}

function buildNftItemDraft(record) {
  if (!record) {
    return null;
  }

  return {
    id: String(record.id),
    collectionId: record.collectionId ?? null,
    importJobId: record.importJobId ?? null,
    previewAssetId: record.previewAssetId ?? null,
    tokenIndex: normalizeIntegerValue(record.tokenIndex, 0, 0),
    baseName: record.baseName,
    itemName: record.itemName,
    sourceImagePath: record.sourceImagePath,
    sourceMetadataPath: record.sourceMetadataPath,
    imageUrl: record.imageUrl ?? null,
    attributes: normalizeCollectionJson(record.attributes, []),
    metadata: normalizeCollectionJson(record.metadata, {}),
    createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : null,
    updatedAt: record.updatedAt ? new Date(record.updatedAt).toISOString() : null,
  };
}

function buildSourceAssetContentUrl(assetId) {
  return `/api/assets/${encodeURIComponent(String(assetId))}/content`;
}

function buildImportJobItemImageUrl(importJobId, tokenIndex) {
  return `/api/import-jobs/${encodeURIComponent(String(importJobId))}/items/${encodeURIComponent(String(tokenIndex))}/image`;
}

function buildCollectionItemImageUrl(collectionId, tokenIndex) {
  return `/api/collections/${encodeURIComponent(String(collectionId))}/items/${encodeURIComponent(String(tokenIndex))}/image`;
}

function buildNftItemDraftWithImageUrl(record) {
  const item = buildNftItemDraft(record);

  if (!item) {
    return null;
  }

  return {
    ...item,
    imageUrl: item.previewAssetId
      ? buildSourceAssetContentUrl(item.previewAssetId)
      : item.collectionId
        ? buildCollectionItemImageUrl(item.collectionId, item.tokenIndex)
        : item.importJobId
          ? buildImportJobItemImageUrl(item.importJobId, item.tokenIndex)
          : null,
  };
}

function mapCollectionToDatabaseRecord(collection, createdAt = new Date()) {
  return {
    id: String(collection.id),
    slug: collection.slug,
    kind: normalizeCollectionKind(collection.kind),
    executionMode: normalizeExecutionMode(collection.executionMode),
    name: collection.name,
    symbol: collection.symbol,
    creator: collection.creator,
    ownerUserId: collection.ownerUserId ?? null,
    verified: Boolean(collection.verified),
    status: collection.status,
    priceTon: Number(collection.priceTon),
    totalSupply: Number(collection.totalSupply),
    minted: Number(collection.minted),
    holders: Number(collection.holders),
    revenueTon: Number(collection.revenueTon),
    availableTon: Number(collection.availableTon),
    royaltyPercent: Number(collection.royaltyPercent),
    description: collection.description,
    cardImage: collection.cardImage,
    bannerImage: collection.bannerImage,
    previewImages: clone(collection.previewImages),
    timeLeft: collection.timeLeft,
    maxPerWallet: Number(collection.maxPerWallet),
    contractAddress: collection.contractAddress,
    avatarText: collection.avatarText,
    websiteUrl: collection.websiteUrl,
    telegramUrl: collection.telegramUrl,
    mintPageUrl: collection.mintPageUrl,
    shortLink: collection.shortLink,
    embedCode: collection.embedCode,
    options: clone(collection.options),
    draftConfig: collection.draftConfig ? clone(collection.draftConfig) : null,
    publishedConfig: collection.publishedConfig ? clone(collection.publishedConfig) : null,
    configVersion: normalizeIntegerValue(collection.configVersion, 1, 1),
    publishedAt: collection.publishedAt ? new Date(collection.publishedAt) : null,
    salePhases: clone(collection.salePhases),
    allowlist: clone(collection.allowlist),
    activity: clone(collection.activity),
    analytics: clone(collection.analytics),
    payoutSplits: clone(collection.payoutSplits),
    ownerAddress: collection.ownerAddress,
    createdAt,
    updatedAt: createdAt,
  };
}

function buildPersistedCollection(record) {
  const collection = {
    id: String(record.id),
    slug: record.slug,
    kind: normalizeCollectionKind(record.kind),
    executionMode: normalizeExecutionMode(record.executionMode),
    name: record.name,
    symbol: record.symbol,
    creator: record.creator,
    ownerUserId: record.ownerUserId ?? null,
    verified: record.verified,
    status: record.status,
    priceTon: Number(record.priceTon),
    totalSupply: Number(record.totalSupply),
    minted: Number(record.minted),
    holders: Number(record.holders),
    revenueTon: Number(record.revenueTon),
    availableTon: Number(record.availableTon),
    royaltyPercent: Number(record.royaltyPercent),
    description: record.description,
    cardImage: record.cardImage,
    bannerImage: record.bannerImage,
    previewImages: normalizeCollectionJson(record.previewImages, []),
    timeLeft: record.timeLeft,
    maxPerWallet: Number(record.maxPerWallet),
    contractAddress: record.contractAddress,
    avatarText: record.avatarText,
    websiteUrl: record.websiteUrl,
    telegramUrl: record.telegramUrl,
    mintPageUrl: record.mintPageUrl,
    shortLink: record.shortLink,
    embedCode: record.embedCode,
    options: normalizeCollectionJson(record.options, {}),
    draftConfig: normalizeCollectionJson(record.draftConfig, null),
    publishedConfig: normalizeCollectionJson(record.publishedConfig, null),
    configVersion: normalizeIntegerValue(record.configVersion, 1, 1),
    publishedAt: record.publishedAt ?? null,
    salePhases: normalizeCollectionJson(record.salePhases, []),
    allowlist: normalizeCollectionJson(record.allowlist, []),
    activity: normalizeCollectionJson(record.activity, []),
    analytics: normalizeCollectionJson(record.analytics, {}),
    payoutSplits: normalizeCollectionJson(record.payoutSplits, []),
    ownerAddress: record.ownerAddress,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };

  const publishedConfig = getPublishedCollectionConfig(collection);

  if (!publishedConfig) {
    return collection;
  }

  const publishedSummary = buildPublishedCollectionSummary(collection, publishedConfig);

  return {
    ...collection,
    status: publishedSummary.status,
    priceTon: publishedSummary.priceTon,
    timeLeft: publishedSummary.timeLeft,
    maxPerWallet: publishedSummary.maxPerWallet,
    salePhases: publishedSummary.salePhases,
    allowlist: publishedSummary.allowlist,
  };
}

function buildStickerAsset(record) {
  if (!record) {
    return null;
  }

  return {
    id: String(record.id),
    title: record.title ?? null,
    order: Number(record.order) || 0,
    format: String(record.format ?? "webm"),
    fileUrl: buildStickerAssetContentUrl(record.id),
    previewUrl: record.previewPath ? buildStickerAssetPreviewUrl(record.id) : null,
    lottieUrl: record.lottieSourcePath ? buildStickerAssetLottieUrl(record.id) : null,
    emojiList: Array.isArray(record.emojiJson) ? record.emojiJson.map((value) => String(value ?? "").trim()).filter(Boolean) : [],
    keywords: Array.isArray(record.keywordsJson) ? record.keywordsJson.map((value) => String(value ?? "").trim()).filter(Boolean) : [],
    validationStatus: String(record.validationStatus ?? "pending"),
    validationErrors: Array.isArray(record.validationErrorsJson) ? record.validationErrorsJson.map((value) => String(value ?? "").trim()).filter(Boolean) : [],
    sizeBytes: Number(record.sizeBytes) || 0,
    width: record.width === null || record.width === undefined ? null : Number(record.width),
    height: record.height === null || record.height === undefined ? null : Number(record.height),
    duration: record.duration === null || record.duration === undefined ? null : Number(record.duration),
    fps: record.fps === null || record.fps === undefined ? null : Number(record.fps),
    codec: record.codec ?? null,
    createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : null,
    updatedAt: record.updatedAt ? new Date(record.updatedAt).toISOString() : null,
  };
}

function getStickerAssetDisplayPreviewUrl(asset) {
  if (!asset) {
    return null;
  }

  if (asset.previewUrl) {
    return asset.previewUrl;
  }

  if (asset.previewPath && asset.id) {
    return buildStickerAssetPreviewUrl(asset.id);
  }

  const format = String(asset.format ?? "").toLowerCase();
  if (format === "webm") {
    return asset.fileUrl ?? (asset.id ? buildStickerAssetContentUrl(asset.id) : null);
  }

  return null;
}

function getStickerPreviewContentType(storageKey) {
  const extension = path.extname(String(storageKey ?? "")).toLowerCase();

  switch (extension) {
    case ".svg":
      return "image/svg+xml";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".png":
    default:
      return "image/png";
  }
}

function buildStickerTemplate(record) {
  if (!record) {
    return null;
  }

  const assets = Array.isArray(record.assets)
    ? record.assets
      .map((asset) => buildStickerAsset(asset))
      .filter(Boolean)
      .sort((left, right) => left.order - right.order)
    : [];
  const heroAssetId = record.heroStickerAssetId ?? record.heroStickerAsset?.id ?? assets[0]?.id ?? null;
  const heroAsset = assets.find((asset) => asset.id === heroAssetId) ?? assets[0] ?? null;
  const coverAssetId = record.coverAssetId ?? record.coverAsset?.id ?? null;
  const coverAsset = assets.find((asset) => asset.id === coverAssetId) ?? heroAsset;

  return {
    id: String(record.id),
    collectionId: record.collectionId ? String(record.collectionId) : null,
    title: String(record.title ?? "").trim() || "Untitled Sticker Pack",
    description: String(record.description ?? "").trim(),
    format: String(record.format ?? "webm"),
    status: String(record.status ?? "draft"),
    stickerCount: Number(record.stickerCount) || assets.length,
    telegramSharedSetName: record.telegramSharedSetName ?? null,
    heroStickerAssetId: heroAssetId,
    coverAssetId,
    heroPreviewUrl: getStickerAssetDisplayPreviewUrl(heroAsset),
    coverPreviewUrl: getStickerAssetDisplayPreviewUrl(coverAsset),
    assets,
    createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : null,
    updatedAt: record.updatedAt ? new Date(record.updatedAt).toISOString() : null,
  };
}

function buildStickerGenerationJob(record) {
  if (!record) {
    return null;
  }

  return {
    id: String(record.id),
    collectionId: record.collectionId ? String(record.collectionId) : null,
    templateId: record.templateId ? String(record.templateId) : null,
    creatorUserId: String(record.creatorUserId ?? ""),
    provider: String(record.provider ?? getConfiguredAiVideoProviderName()),
    prompt: String(record.prompt ?? ""),
    normalizedPrompt: String(record.normalizedPrompt ?? ""),
    status: String(record.status ?? "pending"),
    providerGenerationId: record.providerGenerationId ?? null,
    outputSourcePath: record.outputSourcePath ?? null,
    outputWebmUrl: record.outputWebmPath ? buildStickerGenerationJobOutputUrl(record.id) : null,
    previewUrl: record.previewPath ? buildStickerGenerationJobPreviewUrl(record.id) : null,
    errors: Array.isArray(record.errorsJson) ? record.errorsJson.map((value) => String(value ?? "").trim()).filter(Boolean) : [],
    createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : null,
    updatedAt: record.updatedAt ? new Date(record.updatedAt).toISOString() : null,
  };
}

function buildStickerPackClaim(record) {
  if (!record) {
    return null;
  }

  return {
    id: String(record.id),
    collectionId: String(record.collectionId),
    templateId: String(record.templateId),
    status: String(record.status ?? "pending"),
    telegramStickerSetName: record.telegramStickerSetName ?? null,
    telegramStickerSetTitle: record.telegramStickerSetTitle ?? null,
    telegramAddUrl: record.telegramAddUrl ?? null,
    errorMessage: record.errorMessage ?? null,
    createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : null,
    updatedAt: record.updatedAt ? new Date(record.updatedAt).toISOString() : null,
  };
}

let initializationPromise = null;

async function ensureStoreInitialized() {
  if (!initializationPromise) {
    initializationPromise = (async () => {
      await prisma.$connect();

      const collectionCount = await prisma.collection.count();

      if (collectionCount > 0) {
        return;
      }

      const seedStartedAt = Date.now();
      await prisma.collection.createMany({
        data: seedCollections.map((collection, index) =>
          mapCollectionToDatabaseRecord(collection, new Date(seedStartedAt - index * 60_000))),
      });
    })();
  }

  return initializationPromise;
}

async function ensureSessionRecord(sessionId) {
  await ensureStoreInitialized();

  if (sessionId) {
    const existingSession = await prisma.session.findUnique({
      where: { id: sessionId },
      include: { user: true },
    });

    if (existingSession) {
      const sessionRecord = await prisma.session.update({
        where: { id: sessionId },
        data: { updatedAt: new Date() },
        include: { user: true },
      });

      return { sessionRecord, isNew: false };
    }
  }

  const sessionRecord = await prisma.session.create({
    data: createSessionRecord(),
    include: { user: true },
  });

  return { sessionRecord, isNew: true };
}

async function getSessionRecord(sessionId) {
  if (!sessionId) {
    return null;
  }

  await ensureStoreInitialized();

  return prisma.session.findUnique({
    where: { id: sessionId },
    include: { user: true },
  });
}

async function clearWalletProofChallenge(sessionRecord) {
  if (!sessionRecord) {
    return;
  }

  await prisma.session.update({
    where: { id: sessionRecord.id },
    data: {
      walletProofPayload: null,
      walletProofIssuedAt: null,
    },
    include: { user: true },
  });
}

export async function clearWalletProofChallengeByPayload(payload) {
  const normalizedPayload = typeof payload === "string" ? payload.trim() : "";

  if (!normalizedPayload) {
    return;
  }

  await ensureStoreInitialized();
  await prisma.session.updateMany({
    where: { walletProofPayload: normalizedPayload },
    data: {
      walletProofPayload: null,
      walletProofIssuedAt: null,
    },
  });
}

function getSessionCreatorLabel(sessionRecord) {
  const userRecord = sessionRecord?.user ?? null;

  if (userRecord?.username) {
    return `@${userRecord.username}`;
  }

  if (userRecord?.firstName) {
    return userRecord.firstName;
  }

  if (sessionRecord?.isWalletVerified && sessionRecord.walletName) {
    return sessionRecord.walletName;
  }

  return "Wallet Creator";
}

function getRoleForTelegramUser(telegramUser) {
  const adminIds = getConfiguredAdminTelegramIds();
  return adminIds.has(String(telegramUser.id)) ? "admin" : "user";
}

async function upsertTelegramUser(telegramUser, authData) {
  const normalizedUser = normalizeTelegramUser(telegramUser);

  if (!normalizedUser) {
    const error = new Error("Telegram user is required");
    error.statusCode = 400;
    throw error;
  }

  await ensureStoreInitialized();

  const now = new Date();
  const userId = `tg:${normalizedUser.id}`;
  const role = getRoleForTelegramUser(normalizedUser);
  const telegramId = BigInt(normalizedUser.id);

  return prisma.user.upsert({
    where: { id: userId },
    create: {
      id: userId,
      telegramId,
      firstName: normalizedUser.first_name,
      lastName: normalizedUser.last_name ?? null,
      username: normalizedUser.username ?? null,
      languageCode: normalizedUser.language_code ?? null,
      photoUrl: normalizedUser.photo_url ?? null,
      role,
      startParam: authData?.startParam ?? null,
      authDate: authData?.authDate ?? null,
      createdAt: now,
      updatedAt: now,
      lastSeenAt: now,
    },
    update: {
      telegramId,
      firstName: normalizedUser.first_name,
      lastName: normalizedUser.last_name ?? null,
      username: normalizedUser.username ?? null,
      languageCode: normalizedUser.language_code ?? null,
      photoUrl: normalizedUser.photo_url ?? null,
      role,
      startParam: authData?.startParam ?? null,
      authDate: authData?.authDate ?? null,
      lastSeenAt: now,
      updatedAt: now,
    },
  });
}

async function findCollection(collectionId) {
  await ensureStoreInitialized();
  const collection = await prisma.collection.findUnique({
    where: { id: String(collectionId) },
  });

  if (!collection) {
    const error = new Error("Collection not found");
    error.statusCode = 404;
    throw error;
  }

  return buildPersistedCollection(collection);
}

async function getStickerTemplateRecord(templateId, options = {}) {
  await ensureStoreInitialized();
  const templateRecord = await prisma.stickerPackTemplate.findUnique({
    where: { id: String(templateId) },
    include: {
      assets: Boolean(options.includeAssets),
      heroStickerAsset: Boolean(options.includeAssets),
      coverAsset: Boolean(options.includeAssets),
      collection: Boolean(options.includeCollection),
    },
  });

  if (!templateRecord) {
    throw createHttpError(404, "Sticker template not found");
  }

  return templateRecord;
}

async function getStickerTemplateRecordByCollectionId(collectionId, options = {}) {
  await ensureStoreInitialized();
  return prisma.stickerPackTemplate.findUnique({
    where: { collectionId: String(collectionId) },
    include: {
      assets: Boolean(options.includeAssets),
      heroStickerAsset: Boolean(options.includeAssets),
      coverAsset: Boolean(options.includeAssets),
    },
  });
}

function canAccessDetachedStickerTemplate(sessionRecord, templateRecord) {
  if (!sessionRecord || !templateRecord) {
    return false;
  }

  if (isAdminSession(sessionRecord)) {
    return true;
  }

  return Boolean(templateRecord.creatorUserId && sessionRecord.telegramUserId === templateRecord.creatorUserId);
}

async function assertStickerTemplateAccess(sessionRecord, templateRecord, message = "You do not have access to this sticker template") {
  assertAuthenticatedSession(sessionRecord, "Authentication is required to access sticker templates");

  if (templateRecord.collectionId) {
    const collection = await findCollection(templateRecord.collectionId);
    assertCollectionAccess(sessionRecord, collection, message);
    return collection;
  }

  if (!canAccessDetachedStickerTemplate(sessionRecord, templateRecord)) {
    throw createHttpError(403, message);
  }

  return null;
}

async function getStickerAssetRecord(assetId, options = {}) {
  await ensureStoreInitialized();
  const assetRecord = await prisma.stickerAsset.findUnique({
    where: { id: String(assetId) },
    include: {
      template: Boolean(options.includeTemplate),
    },
  });

  if (!assetRecord) {
    throw createHttpError(404, "Sticker asset not found");
  }

  return assetRecord;
}

async function getStickerClaimRecord(claimId, options = {}) {
  await ensureStoreInitialized();
  const claimRecord = await prisma.stickerPackClaim.findUnique({
    where: { id: String(claimId) },
    include: {
      collection: Boolean(options.includeCollection),
      template: Boolean(options.includeTemplate),
      user: Boolean(options.includeUser),
    },
  });

  if (!claimRecord) {
    throw createHttpError(404, "Sticker claim not found");
  }

  return claimRecord;
}

async function assertStickerClaimAccess(sessionRecord, claimRecord, message = "You do not have access to this sticker claim") {
  assertAuthenticatedSession(sessionRecord, "Authentication is required to access sticker claims");

  if (isAdminSession(sessionRecord)) {
    return;
  }

  if (sessionRecord.telegramUserId && sessionRecord.telegramUserId === claimRecord.userId) {
    return;
  }

  const collection = await findCollection(claimRecord.collectionId);
  assertCollectionAccess(sessionRecord, collection, message);
}

function buildStickerPackSummaryFromTemplate(templateRecord) {
  if (!templateRecord) {
    return null;
  }

  const template = buildStickerTemplate(templateRecord);
  const heroPreviewUrl = template?.heroPreviewUrl ?? getStickerAssetDisplayPreviewUrl(template?.assets?.[0]) ?? null;

  return {
    templateId: template.id,
    format: template.format,
    stickerCount: template.stickerCount,
    heroStickerAssetId: template.heroStickerAssetId,
    heroPreviewUrl,
    status: template.status,
  };
}

async function syncCollectionStickerPackSummary(collectionId, templateRecord) {
  if (!collectionId || !templateRecord) {
    return null;
  }

  const summary = buildStickerPackSummaryFromTemplate(templateRecord);
  const nextPreviewImages = templateRecord.assets
    ? templateRecord.assets
      .map((asset) => getStickerAssetDisplayPreviewUrl(asset))
      .filter(Boolean)
      .slice(0, 12)
    : [];
  const heroPreviewUrl = summary?.heroPreviewUrl ?? nextPreviewImages[0] ?? null;
  const collectionRecord = await prisma.collection.findUnique({
    where: { id: String(collectionId) },
  });

  if (!collectionRecord) {
    return null;
  }

  const currentCollection = buildPersistedCollection(collectionRecord);

  return prisma.collection.update({
    where: { id: String(collectionId) },
    data: {
      cardImage: heroPreviewUrl ?? currentCollection.cardImage,
      bannerImage: heroPreviewUrl ?? currentCollection.bannerImage,
      previewImages: nextPreviewImages.length > 0 ? nextPreviewImages : currentCollection.previewImages,
      options: {
        ...clone(currentCollection.options),
        stickerPack: summary,
      },
    },
  });
}

async function refreshStickerTemplateStatus(templateId) {
  const templateRecord = await getStickerTemplateRecord(templateId, { includeAssets: true, includeCollection: true });
  const assetCount = Array.isArray(templateRecord.assets) ? templateRecord.assets.length : 0;
  const invalidCount = Array.isArray(templateRecord.assets)
    ? templateRecord.assets.filter((asset) => asset.validationStatus !== "valid").length
    : 0;
  const nextStatus = assetCount === 0
    ? "draft"
    : invalidCount > 0
      ? "validating"
      : templateRecord.status === "published"
        ? "published"
        : "ready";

  const updated = await prisma.stickerPackTemplate.update({
    where: { id: String(templateId) },
    data: {
      stickerCount: assetCount,
      status: nextStatus,
    },
    include: {
      assets: true,
      heroStickerAsset: true,
      coverAsset: true,
      collection: true,
    },
  });

  if (updated.collectionId) {
    await syncCollectionStickerPackSummary(updated.collectionId, updated);
  }

  return updated;
}

async function storeBufferAsStickerObject(kind, fileName, buffer) {
  const storageKey = createStorageKey({
    assetId: randomUUID(),
    kind,
    originalName: fileName,
  });
  await writeBufferToStorage(buffer, storageKey, {
    maxBytes: Math.max(256 * 1024, buffer.byteLength + 1024),
  });
  return storageKey;
}

async function deleteStickerAssetStorage(assetRecord) {
  await Promise.all([
    assetRecord?.filePath ? deleteStoredObject(assetRecord.filePath) : null,
    assetRecord?.previewPath ? deleteStoredObject(assetRecord.previewPath) : null,
    assetRecord?.lottieSourcePath ? deleteStoredObject(assetRecord.lottieSourcePath) : null,
  ].filter(Boolean));
}

async function getNextStickerAssetOrder(templateId) {
  const lastAsset = await prisma.stickerAsset.findFirst({
    where: { templateId: String(templateId) },
    orderBy: { order: "desc" },
    select: { order: true },
  });

  return (Number(lastAsset?.order) || 0) + 1;
}

async function createStickerAssetRecord(input) {
  const detectedFormat = detectStickerAssetFormat(input.fileName);

  if (!detectedFormat) {
    throw createHttpError(415, "Unsupported sticker format");
  }

  let finalFormat = detectedFormat;
  let fileName = input.fileName;
  let fileBuffer = Buffer.isBuffer(input.fileBuffer) ? input.fileBuffer : Buffer.from(input.fileBuffer);
  let lottieSourcePath = null;
  const emojiList = Array.isArray(input.emojiList) ? input.emojiList.map((value) => String(value ?? "").trim()).filter(Boolean) : [];
  const keywords = Array.isArray(input.keywords) ? input.keywords.map((value) => String(value ?? "").trim()).filter(Boolean) : [];
  const manualErrors = emojiList.length > 0 ? [] : ["At least one emoji is required for every sticker"];

  if (path.extname(fileName).toLowerCase() === ".json") {
    lottieSourcePath = await storeBufferAsStickerObject("metadata", fileName, fileBuffer);
    fileBuffer = Buffer.from(zlib.gzipSync(fileBuffer));
    fileName = `${path.basename(fileName, path.extname(fileName))}.tgs`;
    finalFormat = "tgs";
  }

  const fileStorageKey = await storeBufferAsStickerObject("other", fileName, fileBuffer);
  const absoluteFilePath = resolveStoragePath(fileStorageKey);
  let previewPath = null;
  let summary = null;

  if (finalFormat === "webm") {
    summary = await validateVideoSticker(absoluteFilePath);

    if (input.previewBuffer) {
      previewPath = await storeBufferAsStickerObject("preview", input.previewFileName ?? `${path.basename(fileName, path.extname(fileName))}.png`, input.previewBuffer);
    } else {
      const previewStorageKey = createStorageKey({
        assetId: randomUUID(),
        kind: "preview",
        originalName: `${path.basename(fileName, path.extname(fileName))}.png`,
      });

      try {
        await generateVideoStickerPreview(absoluteFilePath, resolveStoragePath(previewStorageKey));
        previewPath = previewStorageKey;
      } catch {
        previewPath = null;
      }
    }
  } else {
    summary = validateTgsLikeBuffer(fileBuffer, fileName, { emojiList });

    if (input.previewBuffer) {
      previewPath = await storeBufferAsStickerObject("preview", input.previewFileName ?? `${path.basename(fileName, path.extname(fileName))}.png`, input.previewBuffer);
    }
  }

  const validationErrors = [...manualErrors, ...(summary?.errors ?? [])];
  const metadata = summary?.metadata ?? {};
  const assetRecord = await prisma.stickerAsset.create({
    data: {
      id: randomUUID(),
      templateId: String(input.templateId),
      sourceAssetId: input.sourceAssetId ?? null,
      order: input.order ?? await getNextStickerAssetOrder(input.templateId),
      title: input.title ?? null,
      format: finalFormat,
      filePath: fileStorageKey,
      previewPath,
      lottieSourcePath,
      emojiJson: emojiList,
      keywordsJson: keywords,
      validationStatus: validationErrors.length === 0 ? "valid" : "invalid",
      validationErrorsJson: validationErrors,
      sizeBytes: Number(metadata.sizeBytes) || fileBuffer.byteLength,
      width: metadata.width === undefined ? null : Number(metadata.width),
      height: metadata.height === undefined ? null : Number(metadata.height),
      duration: metadata.duration === undefined ? null : Number(metadata.duration),
      fps: metadata.fps === undefined ? null : Number(metadata.fps),
      codec: metadata.codec ?? null,
    },
  });

  return assetRecord;
}

function normalizeStickerTemplateFormat(value, fallback = "webm") {
  const normalized = String(value ?? "").trim().toLowerCase();

  if (normalized === "tgs" || normalized === "mixed") {
    return normalized;
  }

  return fallback;
}

function getPublicAppBaseUrl() {
  const value = String(process.env.PUBLIC_APP_URL || process.env.TELEGRAM_MINI_APP_URL || "").trim();
  return value ? value.replace(/\/+$/, "") : null;
}

function buildPublicSourceAssetUrl(assetId) {
  const baseUrl = getPublicAppBaseUrl();

  if (!baseUrl) {
    return null;
  }

  try {
    const token = signPublicAssetToken(String(assetId), 1800);
    return `${baseUrl}/api/public/sticker-refs/${encodeURIComponent(token)}`;
  } catch {
    return null;
  }
}

export async function resolvePublicStickerRef(token) {
  const verification = verifyPublicAssetToken(token);

  if (!verification) {
    throw createHttpError(404, "Invalid sticker reference token");
  }

  if (verification.expired) {
    throw createHttpError(410, "Sticker reference token has expired");
  }

  const assetRecord = await prisma.sourceAsset.findUnique({
    where: { id: String(verification.assetId) },
  });

  if (!assetRecord || assetRecord.status === "deleted") {
    throw createHttpError(404, "Sticker reference asset not found");
  }

  return {
    contentType: assetRecord.contentType,
    storagePath: resolveStoragePath(assetRecord.storageKey),
    cacheControl: "private, max-age=600",
  };
}

function buildCollectionSlugCandidate(baseSlug, attempt) {
  if (attempt <= 0) {
    return baseSlug;
  }

  return `${baseSlug}-${attempt + 1}`;
}

function deriveDashboardStats(collections) {
  const totalCollections = collections.length;
  const liveCollections = collections.filter((collection) => collection.status === "Live").length;
  const totalMinted = collections.reduce((sum, collection) => sum + collection.minted, 0);
  const totalRevenue = collections.reduce((sum, collection) => sum + collection.revenueTon, 0);
  const values = [String(totalCollections), String(liveCollections), formatCompactNumber(totalMinted), `${formatCompactNumber(Math.round(totalRevenue))} TON`];

  return dashboardStatsConfig.map((item, index) => ({
    label: item.label,
    color: item.color,
    value: values[index],
  }));
}

export async function initializeStore() {
  await ensureStoreInitialized();
}

export async function ensureSession(sessionId) {
  const { sessionRecord, isNew } = await ensureSessionRecord(sessionId);

  return {
    session: buildPublicSession(sessionRecord),
    sessionId: sessionRecord.id,
    isNew,
  };
}

export async function getSession(sessionId) {
  if (!sessionId) {
    return null;
  }

  const sessionRecord = await getSessionRecord(sessionId);
  return sessionRecord ? buildPublicSession(sessionRecord) : null;
}

export async function authenticateTelegramSession(sessionId, authData) {
  const { sessionRecord } = await ensureSessionRecord(sessionId);
  const userRecord = await upsertTelegramUser(authData?.user, authData);
  const updatedSession = await reconcileTelegramSession(sessionRecord, userRecord);

  return {
    sessionId: updatedSession.id,
    session: buildPublicSession(updatedSession),
    user: buildPublicUser(userRecord),
  };
}

// Records a Telegram initData signature and rejects it if the same hash has
// already been seen. Prevents replay of captured initData payloads during
// their (short) TTL window.
export async function registerTelegramInitDataNonce(hash, authDate, ttlSeconds) {
  const normalizedHash = String(hash ?? "").trim();

  if (!normalizedHash) {
    throw createHttpError(400, "Telegram initData hash is missing");
  }

  const expiresAt = new Date((Number(authDate || 0) + Number(ttlSeconds || 0)) * 1000);

  try {
    await prisma.telegramInitDataNonce.create({
      data: {
        hash: normalizedHash,
        authDate: Number(authDate || 0),
        expiresAt,
      },
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw createHttpError(401, "Telegram initData has already been used");
    }
    throw error;
  }

  // Best-effort prune of expired nonces so the table stays small.
  prisma.telegramInitDataNonce
    .deleteMany({ where: { expiresAt: { lt: new Date() } } })
    .catch(() => {});
}

export async function connectSession(sessionId, walletPayload) {
  const { sessionRecord } = await ensureSessionRecord(sessionId);
  const normalizedWallet = normalizeWalletConnection(walletPayload);
  const walletChanged =
    sessionRecord.walletAddressRaw !== normalizedWallet.walletAddressRaw ||
    sessionRecord.walletChain !== normalizedWallet.walletChain ||
    sessionRecord.walletAppName !== normalizedWallet.walletAppName;

  const nextSessionState = {
    telegramUserId: sessionRecord.telegramUserId,
    isWalletVerified: walletChanged ? false : sessionRecord.isWalletVerified,
  };
  const updatedSession = await prisma.session.update({
    where: { id: sessionRecord.id },
    data: {
      connected: true,
      walletName: normalizedWallet.walletName,
      walletAddress: normalizedWallet.walletAddress,
      walletAddressRaw: normalizedWallet.walletAddressRaw,
      walletAppName: normalizedWallet.walletAppName,
      walletChain: normalizedWallet.walletChain,
      isWalletVerified: nextSessionState.isWalletVerified,
      walletVerifiedAt: walletChanged ? null : sessionRecord.walletVerifiedAt,
      walletPublicKey: walletChanged ? null : sessionRecord.walletPublicKey,
      ...deriveSessionAccess(nextSessionState, sessionRecord.user),
    },
    include: { user: true },
  });

  return buildPublicSession(updatedSession);
}

export async function getOrCreateWalletProofChallenge(sessionId, createPayload, shouldRotate = () => false) {
  const { sessionRecord } = await ensureSessionRecord(sessionId);

  if (sessionRecord.walletProofPayload && sessionRecord.walletProofIssuedAt && !shouldRotate(sessionRecord.walletProofIssuedAt.toISOString())) {
    return {
      payload: sessionRecord.walletProofPayload,
      issuedAt: sessionRecord.walletProofIssuedAt.toISOString(),
    };
  }

  const now = new Date();
  const payload = createPayload();
  const updatedSession = await prisma.session.update({
    where: { id: sessionRecord.id },
    data: {
      walletProofPayload: payload,
      walletProofIssuedAt: now,
    },
    include: { user: true },
  });

  return {
    payload: updatedSession.walletProofPayload,
    issuedAt: updatedSession.walletProofIssuedAt.toISOString(),
  };
}

export async function getWalletProofChallenge(sessionId, proofPayload = null) {
  const sessionRecord = await getSessionRecord(sessionId);
  const normalizedPayload = typeof proofPayload === "string" ? proofPayload.trim() : "";

  if (!sessionRecord?.walletProofPayload || !sessionRecord?.walletProofIssuedAt) {
    return null;
  }

  // Session-scoped lookup only. Reject payloads that do not belong to this
  // session — prevents cross-session replay where a signed proof captured from
  // one session is submitted via another.
  if (normalizedPayload && normalizedPayload !== sessionRecord.walletProofPayload) {
    return null;
  }

  return {
    payload: sessionRecord.walletProofPayload,
    issuedAt: sessionRecord.walletProofIssuedAt.toISOString(),
    sessionId: sessionRecord.id,
  };
}

export async function verifyWalletSession(sessionId, walletPayload) {
  const { sessionRecord } = await ensureSessionRecord(sessionId);
  const normalizedWallet = normalizeWalletConnection(walletPayload);
  const now = new Date();
  const updatedSession = await prisma.session.update({
    where: { id: sessionRecord.id },
    data: {
      connected: true,
      walletName: normalizedWallet.walletName,
      walletAddress: normalizedWallet.walletAddress,
      walletAddressRaw: normalizedWallet.walletAddressRaw,
      walletAppName: normalizedWallet.walletAppName,
      walletChain: normalizedWallet.walletChain,
      isWalletVerified: true,
      walletVerifiedAt: now,
      walletPublicKey: String(walletPayload.walletPublicKey ?? "").trim().toLowerCase() || null,
      walletProofPayload: null,
      walletProofIssuedAt: null,
      ...deriveSessionAccess(
        {
          telegramUserId: sessionRecord.telegramUserId,
          isWalletVerified: true,
        },
        sessionRecord.user,
      ),
    },
    include: { user: true },
  });

  return buildPublicSession(updatedSession);
}

export async function disconnectSession(sessionId) {
  const { sessionRecord } = await ensureSessionRecord(sessionId);
  const updatedSession = await prisma.session.update({
    where: { id: sessionRecord.id },
    data: {
      connected: false,
      walletName: null,
      walletAddress: null,
      walletAddressRaw: null,
      walletAppName: null,
      walletChain: null,
      isWalletVerified: false,
      walletVerifiedAt: null,
      walletPublicKey: null,
      walletProofPayload: null,
      walletProofIssuedAt: null,
      ...deriveSessionAccess(
        {
          telegramUserId: sessionRecord.telegramUserId,
          isWalletVerified: false,
        },
        sessionRecord.user,
      ),
    },
    include: { user: true },
  });

  return buildPublicSession(updatedSession);
}

async function listPersistedCollections() {
  await ensureStoreInitialized();
  const collections = await prisma.collection.findMany({
    orderBy: { createdAt: "desc" },
  });

  return collections.map(buildPersistedCollection);
}

export async function getHomeData() {
  const collections = sortCollectionsForDiscovery(await listPersistedCollections());
  const totalMinted = collections.reduce((sum, collection) => sum + collection.minted, 0);
  const totalCreators = new Set(collections.map((collection) => collection.creator)).size;
  const totalVolume = collections.reduce((sum, collection) => sum + collection.revenueTon, 0);
  const liveCollections = collections.filter((collection) => collection.status === "Live");
  const upcomingCollections = collections.filter((collection) => collection.status === "Upcoming");
  const closedCollections = collections.filter((collection) => collection.status === "Closed");
  const soldOutCollections = collections.filter((collection) => collection.status === "Sold Out");

  return {
    stats: [
      { label: "Collections", value: `${collections.length}` },
      { label: "Collectibles Minted", value: formatCompactNumber(totalMinted) },
      { label: "Creators", value: `${totalCreators}` },
      { label: "Volume", value: `${formatCompactNumber(Math.round(totalVolume))} TON` },
    ],
    liveCollections: liveCollections.slice(0, 4).map(buildCollectionCard),
    endingSoonCollections: [...liveCollections].sort(compareCollectionsEndingSoon).slice(0, 3).map(buildCollectionCard),
    upcomingCollections: upcomingCollections.slice(0, 4).map(buildCollectionCard),
    closedCollections: closedCollections.slice(0, 4).map(buildCollectionCard),
    soldOutCollections: soldOutCollections.slice(0, 4).map(buildCollectionCard),
    faqs: clone(homeFaqs),
    compatibility: clone(compatibility),
  };
}

export async function listCollections(filters = {}) {
  const collections = sortCollectionsForDiscovery(await listPersistedCollections());
  const search = String(filters.search ?? "").trim().toLowerCase();
  const status = String(filters.status ?? "All");
  const kind = normalizeCollectionKind(filters.kind ?? "nft") === "nft" && String(filters.kind ?? "All") === "All"
    ? "All"
    : normalizeCollectionKind(filters.kind);

  return collections
    .filter((collection) => {
      if (search && !collection.name.toLowerCase().includes(search) && !collection.creator.toLowerCase().includes(search)) {
        return false;
      }

      if (status !== "All" && collection.status !== status) {
        return false;
      }

      if (kind !== "All" && collection.kind !== kind) {
        return false;
      }

      return true;
    })
    .map(buildCollectionCard);
}

export async function getCollection(collectionId, sessionId = null) {
  const sessionRecord = sessionId ? await getSessionRecord(sessionId) : null;
  const collection = await findCollection(collectionId);
  return enrichCollectionDetailWithPreviewItems(buildCollectionDetail(collection, sessionRecord), collection.id, sessionRecord);
}

async function getOwnedCollections(sessionRecord) {
  const collections = await listPersistedCollections();

  if (isAdminSession(sessionRecord)) {
    return collections;
  }

  return collections.filter((collection) => canManageCollection(sessionRecord, collection));
}

export async function getDashboardData(sessionId) {
  const sessionRecord = await getSessionRecord(sessionId);
  assertAuthenticatedSession(sessionRecord, "Authentication is required to open the dashboard");
  const collections = await getOwnedCollections(sessionRecord);
  return {
    stats: deriveDashboardStats(collections),
    collections: collections.map((collection) => ({
      ...buildCollectionCard(collection),
      revenue: `${formatTon(collection.revenueTon)} TON`,
    })),
  };
}

export async function createUploadPresign(input, sessionId) {
  await ensureStoreInitialized();
  await ensureStorageRoot();
  const sessionRecord = await getSessionRecord(sessionId);
  assertAuthenticatedSession(sessionRecord, "Authenticate before uploading assets");
  const normalizedInput = validateUploadRequestInput(input);
  const collectionId = normalizeOptionalString(input?.collectionId);

  if (collectionId) {
    const collection = await findCollection(collectionId);
    assertCollectionAccess(sessionRecord, collection, "You do not have access to upload files for this collection");
  }

  const assetId = randomUUID();
  const uploadToken = createUploadToken();
  const uploadTokenExpiresAt = buildUploadTokenExpiration();
  const owner = getUploadOwnerIdentity(sessionRecord);
  const assetRecord = await prisma.sourceAsset.create({
    data: {
      id: assetId,
      collectionId,
      ownerUserId: owner.ownerUserId,
      ownerWalletAddress: owner.ownerWalletAddress,
      kind: normalizedInput.kind,
      provider: getStorageProvider(),
      originalName: normalizedInput.originalName,
      storageKey: createStorageKey({
        assetId,
        kind: normalizedInput.kind,
        originalName: normalizedInput.originalName,
      }),
      contentType: normalizedInput.contentType,
      sizeBytes: normalizedInput.requestedSizeBytes,
      metadata: normalizedInput.metadata,
      status: "pending",
      uploadTokenHash: hashUploadToken(uploadToken),
      uploadTokenExpiresAt,
    },
  });

  return {
    asset: buildSourceAsset(assetRecord),
    upload: {
      method: "PUT",
      url: buildUploadPath(assetId, uploadToken),
      expiresAt: uploadTokenExpiresAt.toISOString(),
      headers: {
        "Content-Type": normalizedInput.contentType,
      },
      maxBytes: getUploadKindConstraints(normalizedInput.kind).maxBytes,
    },
  };
}

export async function getUploadAsset(assetId, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const assetRecord = await prisma.sourceAsset.findUnique({
    where: { id: String(assetId) },
  });

  if (!assetRecord) {
    throw createHttpError(404, "Upload asset not found");
  }

  await assertSourceAssetAccess(sessionRecord, assetRecord, "You do not have access to this upload");
  return buildSourceAsset(assetRecord);
}

export async function getSourceAssetContent(assetId, sessionId = null) {
  await ensureStoreInitialized();
  const sessionRecord = sessionId ? await getSessionRecord(sessionId) : null;
  const assetRecord = await prisma.sourceAsset.findUnique({
    where: { id: String(assetId) },
  });

  if (!assetRecord) {
    throw createHttpError(404, "Asset not found");
  }

  if (assetRecord.kind === "preview" && assetRecord.collectionId) {
    const collection = await findCollection(assetRecord.collectionId);
    const isPublic = Boolean(getPublishedCollectionConfig(collection));

    if (!isPublic) {
      await assertSourceAssetAccess(sessionRecord, assetRecord, "You do not have access to this preview asset");
    }
  } else {
    await assertSourceAssetAccess(sessionRecord, assetRecord, "You do not have access to this asset");
  }

  const fileStats = await getStoredObjectStats(assetRecord.storageKey);

  if (!fileStats?.isFile()) {
    throw createHttpError(404, "Asset file is missing from storage");
  }

  return {
    storagePath: resolveStoragePath(assetRecord.storageKey),
    contentType: assetRecord.contentType || "application/octet-stream",
    cacheControl: assetRecord.kind === "preview" && assetRecord.collectionId
      ? "public, max-age=31536000, immutable"
      : "private, max-age=60",
  };
}

async function getImportJobSourceArchive(importJobRecord) {
  const assetRecord = importJobRecord?.inputAssetId
    ? await prisma.sourceAsset.findUnique({
        where: { id: importJobRecord.inputAssetId },
      })
    : null;

  if (!assetRecord) {
    throw createHttpError(404, "Import source asset not found");
  }

  if (assetRecord.status !== "ready") {
    throw createHttpError(409, "Source archive is not ready for import");
  }

  const archiveStats = await getStoredObjectStats(assetRecord.storageKey);

  if (!archiveStats?.isFile()) {
    throw createHttpError(409, "Source archive is missing from storage");
  }

  return assetRecord;
}

async function listImportJobPreviewAssets(importJobId) {
  const existingDraftItems = await prisma.nftItemDraft.findMany({
    where: { importJobId: String(importJobId) },
    select: {
      previewAssetId: true,
    },
  });
  const previousPreviewAssetIds = existingDraftItems.map((item) => item.previewAssetId).filter(Boolean);

  if (previousPreviewAssetIds.length === 0) {
    return [];
  }

  return prisma.sourceAsset.findMany({
    where: {
      id: { in: previousPreviewAssetIds },
    },
  });
}

async function replaceImportJobDraftItems(importJobRecord, parsedArchive, preparedPreviewAssets) {
  const previousPreviewAssets = await listImportJobPreviewAssets(importJobRecord.id);

  if (previousPreviewAssets.length > 0) {
    await Promise.all(previousPreviewAssets.map((asset) => deleteStoredObject(asset.storageKey)));
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.nftItemDraft.deleteMany({
        where: { importJobId: importJobRecord.id },
      });

      if (previousPreviewAssets.length > 0) {
        await tx.sourceAsset.deleteMany({
          where: {
            id: { in: previousPreviewAssets.map((asset) => asset.id) },
          },
        });
      }

      if (preparedPreviewAssets.length > 0) {
        await tx.sourceAsset.createMany({
          data: preparedPreviewAssets.map((entry) => ({
            id: entry.previewAssetId,
            collectionId: importJobRecord.collectionId,
            ownerUserId: importJobRecord.ownerUserId,
            ownerWalletAddress: importJobRecord.ownerWalletAddress,
            kind: "preview",
            provider: getStorageProvider(),
            originalName: entry.originalName,
            storageKey: entry.previewStorageKey,
            contentType: entry.previewContentType,
            sizeBytes: entry.sizeBytes,
            checksumSha256: entry.checksumSha256,
            metadata: {
              importJobId: importJobRecord.id,
              tokenIndex: entry.item.tokenIndex,
              sourceImagePath: entry.item.sourceImagePath,
            },
            status: "ready",
            uploadedAt: new Date(),
            completedAt: new Date(),
          })),
        });

        await tx.nftItemDraft.createMany({
          data: preparedPreviewAssets.map((entry) => ({
            id: randomUUID(),
            collectionId: importJobRecord.collectionId,
            importJobId: importJobRecord.id,
            previewAssetId: entry.previewAssetId,
            tokenIndex: entry.item.tokenIndex,
            baseName: entry.item.baseName,
            itemName: entry.item.itemName,
            sourceImagePath: entry.item.sourceImagePath,
            sourceMetadataPath: entry.item.sourceMetadataPath,
            attributes: clone(entry.item.attributes),
            metadata: clone(entry.item.metadata),
          })),
        });
      }

      await tx.importJob.update({
        where: { id: importJobRecord.id },
        data: {
          status: "completed",
          progress: 100,
          resultSummary: clone(parsedArchive.summary),
          finishedAt: new Date(),
          error: null,
        },
      });
    });
  } catch (error) {
    await Promise.all(preparedPreviewAssets.map((asset) => deleteStoredObject(asset.previewStorageKey)));
    throw error;
  }
}

async function createUploadPreviewAssets(importJobRecord, assetRecord, parsedArchive) {
  const extractedPreviewAssets = [];
  const archivePath = resolveStoragePath(assetRecord.storageKey);

  for (const item of parsedArchive.items) {
    const imageEntry = await readZipEntryBuffer(archivePath, item.sourceImagePath);

    if (!imageEntry) {
      throw createHttpError(404, `Image "${item.sourceImagePath}" is missing from the source archive`);
    }

    const previewAssetId = randomUUID();
    const previewStorageKey = createStorageKey({
      assetId: previewAssetId,
      kind: "preview",
      originalName: path.basename(item.sourceImagePath),
    });
    const storedPreview = await writeBufferToStorage(imageEntry.buffer, previewStorageKey, {
      maxBytes: getUploadKindConstraints("preview").maxBytes,
    });

    extractedPreviewAssets.push({
      item,
      originalName: path.basename(item.sourceImagePath),
      previewAssetId,
      previewContentType: getEntryContentType(item.sourceImagePath),
      previewStorageKey,
      sizeBytes: storedPreview.sizeBytes,
      checksumSha256: storedPreview.checksumSha256,
    });
  }

  return extractedPreviewAssets;
}

async function createGeneratePreviewAssets(importJobRecord, assetRecord, parsedArchive) {
  const extractedPreviewAssets = [];
  const archivePath = resolveStoragePath(assetRecord.storageKey);

  for (const item of parsedArchive.items) {
    const previewAssetId = randomUUID();
    const previewStorageKey = createStorageKey({
      assetId: previewAssetId,
      kind: "preview",
      originalName: `${item.baseName}.svg`,
    });
    const svgBuffer = await renderGeneratePreviewSvg(archivePath, item.renderLayers);
    const storedPreview = await writeBufferToStorage(svgBuffer, previewStorageKey, {
      maxBytes: getUploadKindConstraints("preview").maxBytes,
    });

    extractedPreviewAssets.push({
      item,
      originalName: `${item.baseName}.svg`,
      previewAssetId,
      previewContentType: "image/svg+xml",
      previewStorageKey,
      sizeBytes: storedPreview.sizeBytes,
      checksumSha256: storedPreview.checksumSha256,
    });
  }

  return extractedPreviewAssets;
}

async function processImportJob(importJobId) {
  if (importJobsInFlight.has(importJobId)) {
    return;
  }

  importJobsInFlight.add(importJobId);

  try {
    const importJobRecord = await prisma.importJob.findUnique({
      where: { id: String(importJobId) },
    });

    if (!importJobRecord || importJobRecord.status === "completed") {
      return;
    }

    const assetRecord = await getImportJobSourceArchive(importJobRecord);

    await prisma.importJob.update({
      where: { id: importJobRecord.id },
      data: {
        status: "running",
        progress: 5,
        startedAt: importJobRecord.startedAt ?? new Date(),
        error: null,
      },
    });

    const archivePath = resolveStoragePath(assetRecord.storageKey);
    const parsedArchive = normalizeImportJobMode(importJobRecord.mode) === "generate"
      ? await importGenerateLayersFromZip(archivePath)
      : await importUploadArchiveFromZip(archivePath);

    await prisma.importJob.update({
      where: { id: importJobRecord.id },
      data: {
        progress: 70,
      },
    });

    const preparedPreviewAssets = normalizeImportJobMode(importJobRecord.mode) === "generate"
      ? await createGeneratePreviewAssets(importJobRecord, assetRecord, parsedArchive)
      : await createUploadPreviewAssets(importJobRecord, assetRecord, parsedArchive);

    await replaceImportJobDraftItems(importJobRecord, parsedArchive, preparedPreviewAssets);
  } catch (error) {
    await prisma.importJob.update({
      where: { id: String(importJobId) },
      data: {
        status: "failed",
        progress: 100,
        error: error instanceof Error ? error.message : String(error ?? "Import failed"),
        finishedAt: new Date(),
      },
    }).catch(() => {});
  } finally {
    importJobsInFlight.delete(importJobId);
  }
}

function scheduleImportJob(importJobId) {
  setTimeout(() => {
    void processImportJob(importJobId);
  }, 0);
}

export async function startImportJob(assetId, mode, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const assetRecord = await prisma.sourceAsset.findUnique({
    where: { id: String(assetId) },
  });

  if (!assetRecord) {
    throw createHttpError(404, "Upload asset not found");
  }

  await assertSourceAssetAccess(sessionRecord, assetRecord, "You do not have access to import this archive");

  if (assetRecord.kind !== "source_archive") {
    throw createHttpError(400, "Only source archive uploads can be imported");
  }

  if (assetRecord.status !== "ready") {
    throw createHttpError(409, "Upload must be completed before import starts");
  }

  const importMode = normalizeImportJobMode(mode);

  const existingCompletedJob = await prisma.importJob.findFirst({
    where: {
      inputAssetId: assetRecord.id,
      mode: importMode,
      status: "completed",
    },
    orderBy: { createdAt: "desc" },
  });

  if (existingCompletedJob) {
    return { job: buildImportJob(existingCompletedJob) };
  }

  const existingActiveJob = await prisma.importJob.findFirst({
    where: {
      inputAssetId: assetRecord.id,
      mode: importMode,
      status: {
        in: ["pending", "running"],
      },
    },
    orderBy: { createdAt: "desc" },
  });

  if (existingActiveJob) {
    scheduleImportJob(existingActiveJob.id);
    return { job: buildImportJob(existingActiveJob) };
  }

  const owner = getUploadOwnerIdentity(sessionRecord);
  const importJobRecord = await prisma.importJob.create({
    data: {
      id: randomUUID(),
      collectionId: assetRecord.collectionId,
      ownerUserId: assetRecord.ownerUserId ?? owner.ownerUserId,
      ownerWalletAddress: assetRecord.ownerWalletAddress ?? owner.ownerWalletAddress,
      mode: importMode,
      status: "pending",
      progress: 0,
      inputAssetId: assetRecord.id,
      resultSummary: {},
    },
  });

  scheduleImportJob(importJobRecord.id);

  return { job: buildImportJob(importJobRecord) };
}

export async function startUploadImport(assetId, sessionId) {
  return startImportJob(assetId, "upload", sessionId);
}

export async function getImportJob(importJobId, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const importJobRecord = await prisma.importJob.findUnique({
    where: { id: String(importJobId) },
  });

  if (!importJobRecord) {
    throw createHttpError(404, "Import job not found");
  }

  await assertImportJobAccess(sessionRecord, importJobRecord, "You do not have access to this import job");

  return {
    job: buildImportJob(importJobRecord),
    items: importJobRecord.status === "completed"
      ? (await prisma.nftItemDraft.findMany({
          where: { importJobId: importJobRecord.id },
          orderBy: { tokenIndex: "asc" },
          take: 12,
        })).map((item) => buildNftItemDraftWithImageUrl(item))
      : [],
  };
}

async function listCollectionPreviewItems(collectionId, limit = 12) {
  const items = await prisma.nftItemDraft.findMany({
    where: { collectionId: String(collectionId) },
    orderBy: { tokenIndex: "asc" },
    take: limit,
  });

  return items
    .map((item) => buildNftItemDraftWithImageUrl(item))
    .filter(Boolean);
}

function normalizePublicBaseUrl(appBaseUrl = null) {
  const configured = normalizeOptionalString(appBaseUrl) ?? getPublicAppBaseUrl();
  return configured ? configured.replace(/\/+$/, "") : null;
}

function buildAbsolutePublicUrl(value, appBaseUrl = null) {
  const normalizedValue = normalizeOptionalString(value);

  if (!normalizedValue) {
    return null;
  }

  if (/^https?:\/\//i.test(normalizedValue) || /^ipfs:\/\//i.test(normalizedValue)) {
    return normalizedValue;
  }

  const baseUrl = normalizePublicBaseUrl(appBaseUrl);

  if (!baseUrl) {
    return normalizedValue;
  }

  return `${baseUrl}${normalizedValue.startsWith("/") ? "" : "/"}${normalizedValue}`;
}

function buildTonMetadataBase(collectionId, appBaseUrl = null) {
  const baseUrl = normalizePublicBaseUrl(appBaseUrl);

  if (!baseUrl) {
    throw createHttpError(500, "PUBLIC_APP_URL is not configured and request origin is unavailable");
  }

  return `${baseUrl}/api/collections/${encodeURIComponent(String(collectionId))}/ton/metadata`;
}

function normalizeCollectionContractAddress(collection) {
  const value = normalizeOptionalString(collection?.contractAddress);

  if (!value || /^EQNEW/i.test(value)) {
    return null;
  }

  return value;
}

function buildTonNftContractSummary(collection) {
  const contract = getCollectionTonNftContract(collection);
  const storedContractAddress = normalizeCollectionContractAddress(collection);

  if (!contract) {
    return {
      status: collection.executionMode === "on_chain" ? "not_prepared" : "simulation",
      address: collection.executionMode === "on_chain" ? storedContractAddress : null,
      network: getTonNetwork(),
    };
  }

  return {
    status: normalizeOptionalString(contract.status) ?? "prepared",
    address: normalizeOptionalString(contract.address) ?? storedContractAddress,
    ownerAddress: normalizeOptionalString(contract.ownerAddress),
    network: normalizeOptionalString(contract.network) ?? getTonNetwork(),
    collectionContentUrl: normalizeOptionalString(contract.collectionContentUrl),
    commonContentUrl: normalizeOptionalString(contract.commonContentUrl),
    lastOrderId: normalizeOptionalString(contract.lastOrderId),
    submittedAt: normalizeOptionalString(contract.submittedAt),
    deployedAt: normalizeOptionalString(contract.deployedAt),
    verification: contract.verification && typeof contract.verification === "object" && !Array.isArray(contract.verification)
      ? contract.verification
      : null,
  };
}

function assertTonNftContractReadyForMint(collection) {
  if (collection.kind !== "nft" || collection.executionMode !== "on_chain") {
    return;
  }

  const contract = getCollectionTonNftContract(collection);

  if (contract?.status !== "deployed") {
    throw createHttpError(409, "Creator must deploy the TON NFT collection contract before public minting");
  }
}

export async function getTonCollectionMetadata(collectionId, appBaseUrl = null) {
  await ensureStoreInitialized();
  const collection = await findCollection(collectionId);

  if (collection.kind !== "nft") {
    throw createHttpError(404, "TON NFT metadata is only available for NFT collections");
  }

  const socialLinks = [collection.websiteUrl, collection.telegramUrl]
    .map((url) => normalizeOptionalString(url))
    .filter(Boolean);

  return {
    name: collection.name,
    description: collection.description,
    image: buildAbsolutePublicUrl(collection.cardImage, appBaseUrl),
    cover_image: buildAbsolutePublicUrl(collection.bannerImage, appBaseUrl),
    social_links: socialLinks,
  };
}

export async function getTonCollectionItemMetadata(collectionId, tokenIndex, appBaseUrl = null) {
  await ensureStoreInitialized();
  const collection = await findCollection(collectionId);

  if (collection.kind !== "nft") {
    throw createHttpError(404, "TON NFT metadata is only available for NFT collections");
  }

  const normalizedIndex = Math.max(0, Math.floor(Number(tokenIndex)));

  if (!Number.isFinite(normalizedIndex)) {
    throw createHttpError(400, "Invalid NFT item index");
  }

  const itemRecord = await prisma.nftItemDraft.findFirst({
    where: {
      collectionId: String(collection.id),
      tokenIndex: normalizedIndex,
    },
  });
  const item = itemRecord ? buildNftItemDraft(itemRecord) : null;
  const imageUrl = buildAbsolutePublicUrl(buildCollectionItemImageUrl(collection.id, normalizedIndex), appBaseUrl);
  const attributes = Array.isArray(item?.attributes)
    ? item.attributes.map((attribute) => ({
        trait_type: normalizeTextValue(attribute.trait_type ?? attribute.traitType ?? attribute.name, "Trait"),
        value: normalizeTextValue(attribute.value, "Unknown"),
      }))
    : [];

  return {
    name: item?.itemName ?? `${collection.name} #${String(normalizedIndex + 1).padStart(3, "0")}`,
    description: collection.description,
    image: imageUrl,
    attributes,
  };
}

async function readPreviewAssetBuffer(previewAssetId) {
  const previewAsset = await prisma.sourceAsset.findUnique({
    where: { id: String(previewAssetId) },
  });

  if (!previewAsset) {
    throw createHttpError(404, "Preview asset not found");
  }

  const fileStats = await getStoredObjectStats(previewAsset.storageKey);

  if (!fileStats?.isFile()) {
    throw createHttpError(404, "Preview asset file is missing from storage");
  }

  return {
    buffer: await fs.promises.readFile(resolveStoragePath(previewAsset.storageKey)),
    contentType: previewAsset.contentType || "application/octet-stream",
  };
}

async function readImportedItemImageFromArchive(importJobRecord, itemRecord) {
  if (itemRecord?.previewAssetId) {
    return readPreviewAssetBuffer(itemRecord.previewAssetId);
  }

  if (!importJobRecord?.inputAssetId) {
    throw createHttpError(404, "Import job archive is missing");
  }

  const assetRecord = await prisma.sourceAsset.findUnique({
    where: { id: importJobRecord.inputAssetId },
  });

  if (!assetRecord) {
    throw createHttpError(404, "Import job archive is missing");
  }

  const archivePath = resolveStoragePath(assetRecord.storageKey);

  if (Array.isArray(itemRecord?.metadata?.renderLayers) && itemRecord.metadata.renderLayers.length > 0) {
    return {
      buffer: await renderGeneratePreviewSvg(archivePath, itemRecord.metadata.renderLayers),
      contentType: "image/svg+xml",
    };
  }

  const imageEntry = await readZipEntryBuffer(archivePath, itemRecord.sourceImagePath);

  if (!imageEntry) {
    throw createHttpError(404, "Imported image is missing from archive");
  }

  return {
    buffer: imageEntry.buffer,
    contentType: getEntryContentType(itemRecord.sourceImagePath),
  };
}

export async function getImportJobItemImage(importJobId, tokenIndex, sessionId = null) {
  await ensureStoreInitialized();
  const sessionRecord = sessionId ? await getSessionRecord(sessionId) : null;
  const importJobRecord = await prisma.importJob.findUnique({
    where: { id: String(importJobId) },
  });

  if (!importJobRecord) {
    throw createHttpError(404, "Import job not found");
  }

  await assertImportJobAccess(sessionRecord, importJobRecord, "You do not have access to this import job");

  const itemRecord = await prisma.nftItemDraft.findFirst({
    where: {
      importJobId: importJobRecord.id,
      tokenIndex: normalizeIntegerValue(tokenIndex, 0, 0),
    },
  });

  if (!itemRecord) {
    throw createHttpError(404, "Imported item not found");
  }

  return readImportedItemImageFromArchive(importJobRecord, itemRecord);
}

export async function getCollectionItemImage(collectionId, tokenIndex, sessionId = null) {
  await ensureStoreInitialized();
  const sessionRecord = sessionId ? await getSessionRecord(sessionId) : null;
  const collection = await findCollection(collectionId);
  const isPublic = Boolean(getPublishedCollectionConfig(collection));

  if (!isPublic) {
    assertCollectionAccess(sessionRecord, collection, "You do not have access to this collection");
  }

  const itemRecord = await prisma.nftItemDraft.findFirst({
    where: {
      collectionId: collection.id,
      tokenIndex: normalizeIntegerValue(tokenIndex, 0, 0),
    },
    include: {
      importJob: true,
    },
  });

  if (!itemRecord || !itemRecord.importJob) {
    throw createHttpError(404, "Collection item not found");
  }

  return readImportedItemImageFromArchive(itemRecord.importJob, itemRecord);
}

export async function uploadSourceAssetContent(assetId, uploadToken, readableStream, headers = {}) {
  await ensureStoreInitialized();
  const assetRecord = await prisma.sourceAsset.findUnique({
    where: { id: String(assetId) },
  });

  if (!assetRecord) {
    throw createHttpError(404, "Upload asset not found");
  }

  if (!uploadToken) {
    throw createHttpError(401, "Upload token is invalid or expired");
  }

  const hashedToken = hashUploadToken(uploadToken);
  const constraints = getUploadKindConstraints(assetRecord.kind);
  const headerContentType = String(headers["content-type"] ?? headers["Content-Type"] ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (headerContentType && headerContentType !== normalizeContentType(assetRecord.contentType)) {
    throw createHttpError(400, "Upload content type does not match the signed upload");
  }

  const contentLengthHeader = Number(headers["content-length"] ?? headers["Content-Length"]);

  if (Number.isFinite(contentLengthHeader) && contentLengthHeader > constraints.maxBytes) {
    throw createHttpError(400, `Upload exceeds the ${constraints.maxBytes} byte limit for ${assetRecord.kind}`);
  }

  // Atomic single-use consume: only transition pending → uploading when the
  // token hash matches and is still fresh. If count is 0, the token was
  // wrong, expired, or already consumed in a parallel request.
  const claim = await prisma.sourceAsset.updateMany({
    where: {
      id: assetRecord.id,
      uploadTokenHash: hashedToken,
      uploadTokenExpiresAt: { gt: new Date() },
      status: "pending",
    },
    data: {
      status: "uploading",
    },
  });

  if (claim.count !== 1) {
    throw createHttpError(401, "Upload token is invalid, expired, or already consumed");
  }

  try {
    const uploadResult = await writeUploadStream(readableStream, assetRecord.storageKey, {
      maxBytes: constraints.maxBytes,
    });
    const updatedRecord = await prisma.sourceAsset.update({
      where: { id: assetRecord.id },
      data: {
        status: "uploaded",
        sizeBytes: uploadResult.sizeBytes,
        checksumSha256: uploadResult.checksumSha256,
        uploadedAt: new Date(),
      },
    });

    return buildSourceAsset(updatedRecord);
  } catch (error) {
    const existingMetadata = normalizeCollectionJson(assetRecord.metadata, {});

    await prisma.sourceAsset.update({
      where: { id: assetRecord.id },
      data: {
        status: "failed",
        metadata: {
          ...existingMetadata,
          lastError: error instanceof Error ? error.message : String(error ?? "Upload failed"),
        },
      },
    });

    throw error?.code === "UPLOAD_TOO_LARGE"
      ? createHttpError(400, `Upload exceeds the ${constraints.maxBytes} byte limit for ${assetRecord.kind}`)
      : error;
  }
}

export async function completeUpload(assetId, input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const assetRecord = await prisma.sourceAsset.findUnique({
    where: { id: String(assetId) },
  });

  if (!assetRecord) {
    throw createHttpError(404, "Upload asset not found");
  }

  await assertSourceAssetAccess(sessionRecord, assetRecord, "You do not have access to finalize this upload");

  if (!["uploaded", "ready"].includes(assetRecord.status)) {
    throw createHttpError(409, "Upload content is not available yet");
  }

  const objectStats = await getStoredObjectStats(assetRecord.storageKey);

  if (!objectStats?.isFile()) {
    throw createHttpError(409, "Uploaded file is missing from storage");
  }

  const expectedChecksum = normalizeOptionalString(input?.checksumSha256);

  if (expectedChecksum && assetRecord.checksumSha256 && expectedChecksum !== assetRecord.checksumSha256) {
    throw createHttpError(409, "Uploaded file checksum does not match the expected checksum");
  }

  const updatedRecord = await prisma.sourceAsset.update({
    where: { id: assetRecord.id },
    data: {
      status: "ready",
      completedAt: new Date(),
      sizeBytes: normalizeIntegerValue(objectStats.size, assetRecord.sizeBytes, 0),
      uploadTokenHash: null,
      uploadTokenExpiresAt: null,
    },
  });

  return buildSourceAsset(updatedRecord);
}

export async function createCollection(input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  assertAuthenticatedSession(sessionRecord, "Authenticate with Telegram or a verified wallet before creating a collection");
  const collectionKind = normalizeCollectionKind(input?.kind);
  const executionMode = normalizeExecutionMode(input?.executionMode);
  const collectionMode = input?.mode === "upload" ? "upload" : "generate";
  const sourceImportJobId = normalizeOptionalString(input?.sourceImportJobId);
  const stickerTemplateId = normalizeOptionalString(input?.stickerTemplateId);
  let sourceImportJob = null;
  let stickerTemplateRecord = null;
  let preparedGenerateArtifacts = null;

  if (collectionKind === "nft" && !sourceImportJobId) {
    throw createHttpError(400, `${collectionMode === "upload" ? "Upload" : "Generate"} collections require a completed import job`);
  }

  if (collectionKind === "nft" && sourceImportJobId) {
    const importJobRecord = await prisma.importJob.findUnique({
      where: { id: sourceImportJobId },
    });

    if (!importJobRecord) {
      throw createHttpError(404, "Import job not found");
    }

    await assertImportJobAccess(sessionRecord, importJobRecord, "You do not have access to this import job");

    if (normalizeImportJobMode(importJobRecord.mode) !== collectionMode) {
      throw createHttpError(400, `Only ${collectionMode} import jobs can be used to create ${collectionMode} collections`);
    }

    if (importJobRecord.status !== "completed") {
      throw createHttpError(409, "Import job must be completed before collection publish");
    }

    const importItems = await prisma.nftItemDraft.findMany({
      where: { importJobId: importJobRecord.id },
      orderBy: { tokenIndex: "asc" },
    });

    if (importItems.length === 0) {
      throw createHttpError(409, "Import job does not contain any preview items");
    }

    sourceImportJob = {
      record: importJobRecord,
      items: importItems,
      manifest: getImportJobManifest(importJobRecord),
      traits: getGenerateImportTraits(importJobRecord),
      maxUniqueCombinations: getImportJobMaxUniqueCombinations(importJobRecord),
    };
  }

  if (collectionKind === "sticker_pack") {
    if (!sessionRecord.telegramUserId) {
      throw createHttpError(403, "Telegram authentication is required to create sticker drops");
    }

    if (!stickerTemplateId) {
      throw createHttpError(400, "Sticker collections require a sticker pack template");
    }

    stickerTemplateRecord = await getStickerTemplateRecord(stickerTemplateId, {
      includeAssets: true,
      includeCollection: true,
    });
    await assertStickerTemplateAccess(sessionRecord, stickerTemplateRecord, "You do not have access to this sticker template");

    if (stickerTemplateRecord.collectionId) {
      throw createHttpError(409, "Sticker template is already linked to a collection");
    }

    if (!Array.isArray(stickerTemplateRecord.assets) || stickerTemplateRecord.assets.length === 0) {
      throw createHttpError(409, "Sticker template does not contain any assets");
    }
  }

  const id = randomUUID();
  const idToken = id.replace(/-/g, "").slice(0, 10);
  const importManifest = sourceImportJob?.manifest ?? null;
  const stickerTemplate = stickerTemplateRecord ? buildStickerTemplate(stickerTemplateRecord) : null;
  const requestedName = normalizeTextValue(
    input?.name,
    normalizeTextValue(collectionKind === "sticker_pack" ? stickerTemplate?.title : importManifest?.name),
  );
  const baseSlug = slugify(requestedName) || `collection-${idToken}`;
  const imageIndex = getStringHash(id) % placeholderCardImages.length;
  const creator = getSessionCreatorLabel(sessionRecord);
  const publishOnCreate = input?.publishOnCreate !== false;
  const effectivePublishOnCreate = collectionKind === "sbt" ? false : publishOnCreate;
  const fallbackWebsite = `https://onmint.app/${baseSlug}`;
  const fallbackTelegram = `https://t.me/${baseSlug.replace(/-/g, "_")}`;
  const hasExplicitTraits = collectionKind === "nft" && Array.isArray(input?.traits) && input.traits.some((group) => normalizeTextValue(group?.name));
  const draftConfig = normalizeCollectionConfig({
    ...input,
    mode: collectionMode,
    name: requestedName,
    symbol: String(input?.symbol ?? (collectionKind === "sticker_pack" ? requestedName.slice(0, 6) : importManifest?.symbol) ?? "").trim().toUpperCase() || undefined,
    description: normalizeTextValue(
      input?.description,
      normalizeTextValue(collectionKind === "sticker_pack" ? stickerTemplate?.description : importManifest?.description, undefined),
    ),
    totalSupply: collectionKind === "nft" && collectionMode === "upload"
      ? sourceImportJob?.items.length
      : input?.totalSupply,
    traits: hasExplicitTraits
      ? input.traits
      : collectionKind === "nft"
        ? sourceImportJob?.traits
        : [],
    websiteUrl: input?.websiteUrl ?? fallbackWebsite,
    telegramUrl: input?.telegramUrl ?? fallbackTelegram,
    salePhases: Array.isArray(input?.salePhases) && input.salePhases.length > 0
      ? input.salePhases
      : [
          {
            id: `${idToken}-phase-1`,
            name: collectionKind === "sticker_pack"
              ? "Sticker Launch"
              : collectionKind === "sbt"
                ? "Experimental Claim"
                : collectionMode === "upload"
                  ? "Launch Sale"
                  : "Public Sale",
            access: "public",
            priceTon: input?.priceTon,
            walletLimit: input?.maxPerWallet ?? 5,
            startsAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
            endsAt: new Date(Date.now() + (7 * 24 * 60 * 60 * 1000)).toISOString(),
          },
        ],
  });

  if (collectionKind === "nft" && collectionMode === "generate" && sourceImportJob?.maxUniqueCombinations && draftConfig.totalSupply > sourceImportJob.maxUniqueCombinations) {
    throw createHttpError(400, `Generator ZIP can produce up to ${sourceImportJob.maxUniqueCombinations} unique NFT combinations`);
  }

  if (collectionKind === "nft" && collectionMode === "generate" && sourceImportJob) {
    preparedGenerateArtifacts = await prepareGeneratedCollectionArtifacts(sourceImportJob.record, draftConfig);
  }

  const buildBaseCollection = (slug) => {
    const name = draftConfig.name;
    const publicLinks = buildCollectionPublicLinks(slug);
    const stickerSummary = stickerTemplateRecord ? buildStickerPackSummaryFromTemplate(stickerTemplateRecord) : null;
    const stickerPreviewImages = stickerTemplate
      ? stickerTemplate.assets
        .map((asset) => getStickerAssetDisplayPreviewUrl(asset))
        .filter(Boolean)
        .slice(0, 12)
      : [];
    const heroStickerPreview = stickerTemplate?.heroPreviewUrl ?? stickerPreviewImages[0] ?? null;
    const collection = {
      id,
      slug,
      kind: collectionKind,
      executionMode,
      name,
      symbol: draftConfig.symbol,
      creator,
      ownerUserId: sessionRecord?.telegramUserId ?? null,
      verified: false,
      status: "Draft",
      priceTon: draftConfig.priceTon,
      totalSupply: draftConfig.totalSupply,
      minted: 0,
      holders: 0,
      revenueTon: 0,
      availableTon: 0,
      royaltyPercent: draftConfig.royaltyPercent,
      description: draftConfig.description,
      cardImage: heroStickerPreview ?? placeholderCardImages[imageIndex],
      bannerImage: heroStickerPreview ?? placeholderCardImages[imageIndex],
      previewImages: stickerPreviewImages.length > 0 ? clone(stickerPreviewImages) : clone(previewSets[imageIndex % previewSets.length]),
      timeLeft: "Not published",
      maxPerWallet: draftConfig.maxPerWallet,
      contractAddress: "",
      avatarText: name
        .split(" ")
        .map((part) => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase(),
      websiteUrl: draftConfig.websiteUrl ?? fallbackWebsite,
      telegramUrl: draftConfig.telegramUrl ?? fallbackTelegram,
      mintPageUrl: publicLinks.mintPageUrl,
      shortLink: publicLinks.shortLink,
      embedCode: publicLinks.embedCode,
      options: {
        ...clone(draftConfig.options),
        ...(stickerSummary ? { stickerPack: stickerSummary } : {}),
        ...(collectionKind === "sbt" ? { sbtExperimental: true, nonTransferable: true } : {}),
      },
      draftConfig,
      publishedConfig: null,
      configVersion: 1,
      publishedAt: null,
      salePhases: summarizeSalePhases(draftConfig, { totalSupply: draftConfig.totalSupply, minted: 0 }),
      allowlist: flattenAllowlistSegments(draftConfig.allowlistSegments),
      activity: [],
      analytics: {
        summary: [
          { label: "Minted", value: "0" },
          { label: "Revenue", value: "0 TON" },
          { label: "Avg Size", value: "0" },
          { label: "Wallets", value: "0" },
        ],
        velocity: Array.from({ length: 20 }, () => 0),
        funnel: [
          { label: "Views", value: "0", percent: 0 },
          { label: "Connects", value: "0", percent: 0 },
          { label: "Eligible", value: "0", percent: 0 },
          { label: "Mints", value: "0", percent: 0 },
        ],
      },
      payoutSplits: [
        { address: sessionRecord?.isWalletVerified ? sessionRecord.walletAddress : "EQBv...kF", share: 100 },
      ],
      ownerAddress:
        sessionRecord?.isWalletVerified
          ? (sessionRecord.walletAddressRaw ?? sessionRecord.walletAddress)
          : (sessionRecord?.telegramUserId ?? "EQBv...kF"),
    };
    return collection;
  };

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const slug = buildCollectionSlugCandidate(baseSlug, attempt);
    const collection = buildBaseCollection(slug);

    try {
      const createdRecord = await prisma.collection.create({
        data: mapCollectionToDatabaseRecord(collection),
      });
      let finalizedRecord = createdRecord;

      if (collectionKind === "nft" && sourceImportJob && collectionMode === "generate" && preparedGenerateArtifacts) {
        const replacementResult = await prisma.$transaction(async (tx) => replaceCollectionGeneratedItems(
          tx,
          createdRecord.id,
          sourceImportJob.record,
          preparedGenerateArtifacts,
        ));
        finalizedRecord = replacementResult.updatedRecord;
        await Promise.all(replacementResult.previousPreviewStorageKeys.map((storageKey) => deleteStoredObject(storageKey)));
      } else if (collectionKind === "nft" && sourceImportJob) {
        const previewAssetIds = sourceImportJob.items
          .map((item) => item.previewAssetId)
          .filter(Boolean);
        const previewImageUrls = previewAssetIds.map((assetId) => buildSourceAssetContentUrl(assetId)).slice(0, 12);

        finalizedRecord = await prisma.$transaction(async (tx) => {
          await tx.importJob.update({
            where: { id: sourceImportJob.record.id },
            data: {
              collectionId: createdRecord.id,
            },
          });

          await tx.nftItemDraft.updateMany({
            where: { importJobId: sourceImportJob.record.id },
            data: {
              collectionId: createdRecord.id,
            },
          });

          if (sourceImportJob.record.inputAssetId) {
            await tx.sourceAsset.update({
              where: { id: sourceImportJob.record.inputAssetId },
              data: {
                collectionId: createdRecord.id,
              },
            });
          }

          if (previewAssetIds.length > 0) {
            await tx.sourceAsset.updateMany({
              where: {
                id: { in: previewAssetIds },
              },
              data: {
                collectionId: createdRecord.id,
              },
            });
          }

          return tx.collection.update({
            where: { id: createdRecord.id },
            data: previewImageUrls.length > 0
              ? {
                  cardImage: previewImageUrls[0],
                  bannerImage: previewImageUrls[0],
                  previewImages: clone(previewImageUrls),
                }
              : {},
          });
        });
      } else if (collectionKind === "sticker_pack" && stickerTemplateRecord) {
        await prisma.stickerPackTemplate.update({
          where: { id: stickerTemplateRecord.id },
          data: {
            collectionId: createdRecord.id,
          },
        });
        const refreshedTemplate = await refreshStickerTemplateStatus(stickerTemplateRecord.id);
        finalizedRecord = await syncCollectionStickerPackSummary(createdRecord.id, refreshedTemplate) ?? createdRecord;
      }

      const persistedCollection = buildPersistedCollection(finalizedRecord);
      const queuedPublishJob = effectivePublishOnCreate
        ? await enqueuePublishJob(persistedCollection, sessionRecord, persistedCollection.configVersion)
        : null;

      return {
        collection: await enrichCollectionDetailWithPreviewItems(buildCollectionDetail(persistedCollection, sessionRecord), persistedCollection.id, sessionRecord),
        job: queuedPublishJob,
      };
    } catch (error) {
      if (isUniqueConstraintError(error, "slug")) {
        continue;
      }

      if (preparedGenerateArtifacts) {
        await Promise.all(preparedGenerateArtifacts.previewAssets.map((asset) => deleteStoredObject(asset.previewStorageKey)));
      }

      throw error;
    }
  }

  if (preparedGenerateArtifacts) {
    await Promise.all(preparedGenerateArtifacts.previewAssets.map((asset) => deleteStoredObject(asset.previewStorageKey)));
  }

  throw createHttpError(409, "A collection with this name already exists. Try a different name.");
}

export async function prepareNftCollectionDeploy(collectionId, input, sessionId, appBaseUrl = null) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const walletKey = getSessionMintWalletKey(sessionRecord);

  if (!sessionRecord?.connected || !walletKey) {
    throw createHttpError(401, "Connect a TON wallet before deploying the collection contract");
  }

  const prepared = await runTransactionWithRetry(async () => prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT "id"
      FROM "Collection"
      WHERE "id" = ${String(collectionId)}
      FOR UPDATE
    `;

    if (!Array.isArray(lockedRows) || lockedRows.length === 0) {
      throw createHttpError(404, "Collection not found");
    }

    const collectionRecord = await tx.collection.findUnique({
      where: { id: String(collectionId) },
    });

    if (!collectionRecord) {
      throw createHttpError(404, "Collection not found");
    }

    const collection = buildPersistedCollection(collectionRecord);
    assertCollectionAccess(sessionRecord, collection, "You cannot deploy this collection contract");

    if (collection.kind !== "nft") {
      throw createHttpError(400, "Only NFT collections can deploy a TON NFT collection contract");
    }

    if (collection.executionMode !== "on_chain") {
      throw createHttpError(409, "This collection uses simulation mode and does not need a TON contract deploy");
    }

    const existingContract = getCollectionTonNftContract(collection);

    if (existingContract?.status === "deployed") {
      throw createHttpError(409, "TON NFT collection contract is already deployed");
    }

    const metadataBase = buildTonMetadataBase(collection.id, appBaseUrl);
    const deploy = buildNftCollectionDeploy({
      ownerAddress: walletKey,
      royaltyAddress: walletKey,
      royaltyPercent: collection.royaltyPercent,
      nextItemIndex: 0,
      collectionContentUrl: `${metadataBase}/collection.json`,
      commonContentUrl: `${metadataBase}/items/`,
      network: getTonNetwork(),
      deployAmountTon: input?.deployAmountTon,
    });
    const orderId = randomUUID().replace(/-/g, "");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TON_NFT_DEPLOY_ORDER_TTL_MS);
    const currentDeployOrders = pruneTonNftDeployOrders(getCollectionTonNftDeployOrders(collection));
    const deployOrder = {
      id: orderId,
      collectionId: collection.id,
      walletAddress: walletKey,
      ownerAddress: walletKey,
      address: deploy.friendlyAddress,
      amountNano: deploy.transaction.messages[0].amount,
      network: getTonNetwork(),
      status: "prepared",
      stateInitHash: deploy.stateInitHash,
      codeHash: deploy.codeHash,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
    const tonNftContract = {
      ...(existingContract ?? {}),
      status: "prepared",
      address: deploy.friendlyAddress,
      ownerAddress: walletKey,
      network: getTonNetwork(),
      collectionContentUrl: `${metadataBase}/collection.json`,
      commonContentUrl: `${metadataBase}/items/`,
      stateInitHash: deploy.stateInitHash,
      codeHash: deploy.codeHash,
      lastOrderId: orderId,
      deployOrders: {
        ...currentDeployOrders,
        [orderId]: deployOrder,
      },
      preparedAt: now.toISOString(),
    };

    await tx.collection.update({
      where: { id: collection.id },
      data: {
        options: {
          ...collection.options,
          tonNftContract,
        },
      },
    });

    return {
      order: deployOrder,
      contract: buildTonNftContractSummary({
        ...collection,
        options: {
          ...collection.options,
          tonNftContract,
        },
      }),
      transaction: {
        ...deploy.transaction,
        validUntil: Math.floor(expiresAt.getTime() / 1000),
      },
    };
  }));

  return prepared;
}

export async function confirmNftCollectionDeploy(collectionId, input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const walletKey = getSessionMintWalletKey(sessionRecord);
  const orderId = normalizeOptionalString(input?.orderId);
  const txBoc = normalizeOptionalString(input?.boc ?? input?.txBoc);

  if (!sessionRecord?.connected || !walletKey) {
    throw createHttpError(401, "Connect a TON wallet before confirming the collection contract deploy");
  }

  if (!orderId) {
    throw createHttpError(400, "Deploy order id is required");
  }

  if (!txBoc) {
    throw createHttpError(400, "Wallet transaction BOC is required");
  }

  const collectionRecord = await prisma.collection.findUnique({
    where: { id: String(collectionId) },
  });

  if (!collectionRecord) {
    throw createHttpError(404, "Collection not found");
  }

  const collection = buildPersistedCollection(collectionRecord);
  assertCollectionAccess(sessionRecord, collection, "You cannot confirm this collection contract deploy");
  const order = getCollectionTonNftDeployOrders(collection)[orderId];

  if (!order) {
    throw createHttpError(404, "TON NFT deploy order not found or expired");
  }

  if (!tonAddressesMatch(order.walletAddress, walletKey)) {
    throw createHttpError(403, "TON NFT deploy order belongs to another wallet");
  }

  if (order.status === "deployed") {
    throw createHttpError(409, "TON NFT collection contract is already deployed");
  }

  const expiresAtMs = Date.parse(String(order.expiresAt ?? ""));

  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    throw createHttpError(409, "TON NFT deploy order expired. Prepare a new deploy transaction");
  }

  const verification = await verifyTonNftContractDeploy(order);
  const deployed = Boolean(verification.verified);

  const updatedRecord = await runTransactionWithRetry(async () => prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT "id"
      FROM "Collection"
      WHERE "id" = ${String(collectionId)}
      FOR UPDATE
    `;

    if (!Array.isArray(lockedRows) || lockedRows.length === 0) {
      throw createHttpError(404, "Collection not found");
    }

    const lockedCollectionRecord = await tx.collection.findUnique({
      where: { id: String(collectionId) },
    });

    if (!lockedCollectionRecord) {
      throw createHttpError(404, "Collection not found");
    }

    const lockedCollection = buildPersistedCollection(lockedCollectionRecord);
    const currentContract = getCollectionTonNftContract(lockedCollection) ?? {};
    const currentOrders = pruneTonNftDeployOrders(getCollectionTonNftDeployOrders(lockedCollection));
    const nextOrder = {
      ...order,
      status: deployed ? "deployed" : "submitted",
      submittedAt: new Date().toISOString(),
      txBocHash: hashTonTransactionBoc(txBoc),
      verification,
      ...(deployed ? { deployedAt: verification.verifiedAt } : {}),
    };
    const tonNftContract = {
      ...currentContract,
      status: deployed ? "deployed" : "submitted",
      address: order.address,
      ownerAddress: order.ownerAddress ?? walletKey,
      network: order.network ?? getTonNetwork(),
      stateInitHash: order.stateInitHash,
      codeHash: order.codeHash,
      lastOrderId: order.id,
      submittedAt: nextOrder.submittedAt,
      ...(deployed ? { deployedAt: verification.verifiedAt } : {}),
      verification,
      deployOrders: {
        ...currentOrders,
        [order.id]: nextOrder,
      },
    };

    return tx.collection.update({
      where: { id: lockedCollection.id },
      data: {
        contractAddress: order.address,
        ownerAddress: order.ownerAddress ?? walletKey,
        options: {
          ...lockedCollection.options,
          tonNftContract,
        },
      },
    });
  }));

  const updatedCollection = buildPersistedCollection(updatedRecord);

  return {
    collection: await enrichManageCollectionWithPreviewItems(updatedCollection),
    contract: buildTonNftContractSummary(updatedCollection),
  };
}

export async function refreshNftCollectionDeploy(collectionId, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const collectionRecord = await prisma.collection.findUnique({
    where: { id: String(collectionId) },
  });

  if (!collectionRecord) {
    throw createHttpError(404, "Collection not found");
  }

  const collection = buildPersistedCollection(collectionRecord);
  assertCollectionAccess(sessionRecord, collection, "You cannot refresh this collection contract deploy");

  if (collection.kind !== "nft") {
    throw createHttpError(400, "Only NFT collections can have a TON NFT collection contract");
  }

  if (collection.executionMode !== "on_chain") {
    throw createHttpError(409, "This collection uses simulation mode and does not have an on-chain deploy status");
  }

  const currentContract = getCollectionTonNftContract(collection);
  const address = normalizeOptionalString(currentContract?.address) ?? normalizeCollectionContractAddress(collection);

  if (!address) {
    throw createHttpError(409, "Prepare the TON NFT contract deploy before refreshing status");
  }

  const verification = await verifyTonNftContractDeploy({
    id: normalizeOptionalString(currentContract?.lastOrderId) ?? "refresh",
    address,
  });
  const deployed = Boolean(verification.verified);
  const updatedRecord = await runTransactionWithRetry(async () => prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT "id"
      FROM "Collection"
      WHERE "id" = ${String(collectionId)}
      FOR UPDATE
    `;

    if (!Array.isArray(lockedRows) || lockedRows.length === 0) {
      throw createHttpError(404, "Collection not found");
    }

    const lockedCollectionRecord = await tx.collection.findUnique({
      where: { id: String(collectionId) },
    });

    if (!lockedCollectionRecord) {
      throw createHttpError(404, "Collection not found");
    }

    const lockedCollection = buildPersistedCollection(lockedCollectionRecord);
    const lockedContract = getCollectionTonNftContract(lockedCollection) ?? {};
    const nextStatus = deployed ? "deployed" : normalizeOptionalString(lockedContract.status) ?? "submitted";
    const tonNftContract = {
      ...lockedContract,
      status: nextStatus,
      address,
      network: normalizeOptionalString(lockedContract.network) ?? getTonNetwork(),
      verification,
      lastCheckedAt: new Date().toISOString(),
      ...(deployed ? { deployedAt: verification.verifiedAt } : {}),
    };

    return tx.collection.update({
      where: { id: lockedCollection.id },
      data: {
        contractAddress: address,
        options: {
          ...lockedCollection.options,
          tonNftContract,
        },
      },
    });
  }));
  const updatedCollection = buildPersistedCollection(updatedRecord);

  return {
    collection: await enrichManageCollectionWithPreviewItems(updatedCollection),
    contract: buildTonNftContractSummary(updatedCollection),
  };
}

export async function prepareNftItemFulfillmentTransaction(collectionId, input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const walletKey = getSessionMintWalletKey(sessionRecord);

  if (!sessionRecord?.connected || !walletKey) {
    throw createHttpError(401, "Connect the collection owner wallet before fulfilling NFT items");
  }

  const prepared = await runTransactionWithRetry(async () => prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT "id"
      FROM "Collection"
      WHERE "id" = ${String(collectionId)}
      FOR UPDATE
    `;

    if (!Array.isArray(lockedRows) || lockedRows.length === 0) {
      throw createHttpError(404, "Collection not found");
    }

    const collectionRecord = await tx.collection.findUnique({
      where: { id: String(collectionId) },
    });

    if (!collectionRecord) {
      throw createHttpError(404, "Collection not found");
    }

    const collection = buildPersistedCollection(collectionRecord);
    assertCollectionAccess(sessionRecord, collection, "You cannot fulfill this collection");
    assertTonNftContractReadyForMint(collection);
    const contract = getCollectionTonNftContract(collection);
    const contractOwner = normalizeOptionalString(contract?.ownerAddress) ?? normalizeOptionalString(collection.ownerAddress);

    if (!contractOwner || !tonAddressesMatch(contractOwner, walletKey)) {
      throw createHttpError(403, "Connect the TON wallet that owns this NFT collection contract");
    }

    const requestedFulfillmentId = normalizeOptionalString(input?.fulfillmentId);
    const requestedLimit = requestedFulfillmentId
      ? 1
      : Math.max(1, Math.min(TON_NFT_FULFILLMENT_BATCH_LIMIT, Math.floor(Number(input?.limit) || TON_NFT_FULFILLMENT_BATCH_LIMIT)));
    const fulfillments = getCollectionOnChainFulfillments(collection);
    const selectedFulfillments = requestedFulfillmentId
      ? fulfillments.filter((item) => item.id === requestedFulfillmentId)
      : fulfillments.filter((item) => item.status === "pending" || item.status === "prepared").slice(0, requestedLimit);
    const fulfillment = selectedFulfillments[0] ?? null;

    if (!fulfillment) {
      throw createHttpError(404, "No pending on-chain NFT item fulfillment found");
    }

    if (selectedFulfillments.some((item) => !["pending", "prepared"].includes(item.status))) {
      throw createHttpError(409, "This NFT item fulfillment is already submitted");
    }

    const mintResults = selectedFulfillments.map((item, index) => buildNftItemMintTransaction({
      collectionAddress: contract.address,
      recipientAddress: item.walletAddress,
      itemIndex: item.itemIndex,
      itemContentPath: item.itemContentPath,
      network: getTonNetwork(),
      queryId: Date.now() + index,
    }));
    const now = new Date().toISOString();
    const preparedById = new Map(selectedFulfillments.map((item, index) => {
      const mint = mintResults[index];
      return [item.id, {
        ...item,
        status: "prepared",
        preparedAt: now,
        ownerWalletAddress: walletKey,
        mintQueryId: mint.queryId,
        transactionAmountNano: mint.transaction.messages[0].amount,
      }];
    }));
    const nextFulfillments = fulfillments.map((item) => preparedById.get(item.id) ?? item);
    const tonNftContract = {
      ...(contract ?? {}),
      lastFulfillmentId: fulfillment.id,
      lastFulfillmentPreparedAt: now,
    };

    await tx.collection.update({
      where: { id: collection.id },
      data: {
        options: {
          ...collection.options,
          tonNftContract,
          onChainFulfillments: nextFulfillments,
        },
      },
    });

    return {
      fulfillment: preparedById.get(fulfillment.id),
      fulfillments: selectedFulfillments.map((item) => preparedById.get(item.id)),
      transaction: {
        validUntil: Math.floor((Date.now() + TON_MINT_TRANSACTION_TTL_SECONDS * 1000) / 1000),
        messages: mintResults.flatMap((mint) => mint.transaction.messages),
      },
    };
  }));

  return prepared;
}

export async function confirmNftItemFulfillmentTransaction(collectionId, input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const walletKey = getSessionMintWalletKey(sessionRecord);
  const fulfillmentIds = Array.isArray(input?.fulfillmentIds)
    ? input.fulfillmentIds.map((value) => normalizeOptionalString(value)).filter(Boolean)
    : [normalizeOptionalString(input?.fulfillmentId)].filter(Boolean);
  const txBoc = normalizeOptionalString(input?.boc ?? input?.txBoc);

  if (!sessionRecord?.connected || !walletKey) {
    throw createHttpError(401, "Connect the collection owner wallet before confirming NFT item fulfillment");
  }

  if (fulfillmentIds.length === 0) {
    throw createHttpError(400, "NFT item fulfillment id is required");
  }

  if (!txBoc) {
    throw createHttpError(400, "Wallet transaction BOC is required");
  }

  const updatedRecord = await runTransactionWithRetry(async () => prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT "id"
      FROM "Collection"
      WHERE "id" = ${String(collectionId)}
      FOR UPDATE
    `;

    if (!Array.isArray(lockedRows) || lockedRows.length === 0) {
      throw createHttpError(404, "Collection not found");
    }

    const collectionRecord = await tx.collection.findUnique({
      where: { id: String(collectionId) },
    });

    if (!collectionRecord) {
      throw createHttpError(404, "Collection not found");
    }

    const collection = buildPersistedCollection(collectionRecord);
    assertCollectionAccess(sessionRecord, collection, "You cannot confirm this NFT item fulfillment");
    assertTonNftContractReadyForMint(collection);
    const contract = getCollectionTonNftContract(collection);
    const contractOwner = normalizeOptionalString(contract?.ownerAddress) ?? normalizeOptionalString(collection.ownerAddress);

    if (!contractOwner || !tonAddressesMatch(contractOwner, walletKey)) {
      throw createHttpError(403, "Connect the TON wallet that owns this NFT collection contract");
    }

    const fulfillments = getCollectionOnChainFulfillments(collection);
    const selectedFulfillments = fulfillments.filter((item) => fulfillmentIds.includes(item.id));
    const selectedIds = new Set(selectedFulfillments.map((item) => item.id));

    if (selectedFulfillments.length !== fulfillmentIds.length) {
      throw createHttpError(404, "One or more NFT item fulfillments were not found");
    }

    if (selectedFulfillments.some((item) => item.status === "submitted" || item.status === "fulfilled")) {
      throw createHttpError(409, "One or more NFT item fulfillments were already submitted");
    }

    const now = new Date().toISOString();
    const nextFulfillments = fulfillments.map((item) => selectedIds.has(item.id)
      ? {
          ...item,
          status: "submitted",
          submittedAt: now,
          ownerWalletAddress: walletKey,
          txBocHash: hashTonTransactionBoc(txBoc),
        }
      : item);
    const tonNftContract = {
      ...(contract ?? {}),
      lastFulfillmentId: fulfillmentIds[0],
      lastFulfillmentSubmittedAt: now,
    };

    return tx.collection.update({
      where: { id: collection.id },
      data: {
        options: {
          ...collection.options,
          tonNftContract,
          onChainFulfillments: nextFulfillments,
        },
      },
    });
  }));

  const updatedCollection = buildPersistedCollection(updatedRecord);

  return {
    collection: await enrichManageCollectionWithPreviewItems(updatedCollection),
    onChainFulfillment: buildOnChainFulfillmentSummary(updatedCollection),
  };
}

export async function refreshNftItemFulfillment(collectionId, input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const requestedFulfillmentId = normalizeOptionalString(input?.fulfillmentId);
  const collectionRecord = await prisma.collection.findUnique({
    where: { id: String(collectionId) },
  });

  if (!collectionRecord) {
    throw createHttpError(404, "Collection not found");
  }

  const collection = buildPersistedCollection(collectionRecord);
  assertCollectionAccess(sessionRecord, collection, "You cannot refresh NFT item fulfillment for this collection");
  assertTonNftContractReadyForMint(collection);
  const fulfillments = getCollectionOnChainFulfillments(collection);
  const fulfillment = requestedFulfillmentId
    ? fulfillments.find((item) => item.id === requestedFulfillmentId)
    : fulfillments.find((item) => item.status === "submitted" || item.status === "prepared");

  if (!fulfillment) {
    throw createHttpError(404, "No NFT item fulfillment is ready to refresh");
  }

  const verification = await verifyNftItemFulfillment(collection, fulfillment);
  const updatedRecord = await runTransactionWithRetry(async () => prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT "id"
      FROM "Collection"
      WHERE "id" = ${String(collectionId)}
      FOR UPDATE
    `;

    if (!Array.isArray(lockedRows) || lockedRows.length === 0) {
      throw createHttpError(404, "Collection not found");
    }

    const lockedCollectionRecord = await tx.collection.findUnique({
      where: { id: String(collectionId) },
    });

    if (!lockedCollectionRecord) {
      throw createHttpError(404, "Collection not found");
    }

    const lockedCollection = buildPersistedCollection(lockedCollectionRecord);
    const lockedFulfillments = getCollectionOnChainFulfillments(lockedCollection);
    const lockedContract = getCollectionTonNftContract(lockedCollection) ?? {};
    const nextFulfillments = lockedFulfillments.map((item) => {
      if (item.id !== fulfillment.id) {
        return item;
      }

      return {
        ...item,
        status: verification.verified ? "fulfilled" : item.status,
        itemAddress: verification.itemAddress,
        verification,
        checkedAt: verification.checkedAt,
        ...(verification.verified ? { fulfilledAt: verification.checkedAt } : {}),
      };
    });
    const tonNftContract = {
      ...lockedContract,
      lastFulfillmentId: fulfillment.id,
      lastFulfillmentCheckedAt: verification.checkedAt,
    };

    return tx.collection.update({
      where: { id: lockedCollection.id },
      data: {
        options: {
          ...lockedCollection.options,
          tonNftContract,
          onChainFulfillments: nextFulfillments,
        },
      },
    });
  }));
  const updatedCollection = buildPersistedCollection(updatedRecord);

  return {
    collection: await enrichManageCollectionWithPreviewItems(updatedCollection),
    onChainFulfillment: buildOnChainFulfillmentSummary(updatedCollection),
    verification,
  };
}

export async function prepareMintTransaction(collectionId, quantity, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const walletKey = getSessionMintWalletKey(sessionRecord);

  if (!sessionRecord?.connected || !walletKey) {
    throw createHttpError(401, "Connect a TON wallet before minting");
  }

  const normalizedQuantity = Math.floor(Number(quantity));

  if (!Number.isFinite(normalizedQuantity) || normalizedQuantity <= 0) {
    throw createHttpError(400, "Mint quantity must be greater than zero");
  }

  const prepared = await runTransactionWithRetry(async () => prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT "id"
      FROM "Collection"
      WHERE "id" = ${String(collectionId)}
      FOR UPDATE
    `;

    if (!Array.isArray(lockedRows) || lockedRows.length === 0) {
      throw createHttpError(404, "Collection not found");
    }

    const collectionRecord = await tx.collection.findUnique({
      where: { id: String(collectionId) },
    });

    if (!collectionRecord) {
      throw createHttpError(404, "Collection not found");
    }

    const collection = buildPersistedCollection(collectionRecord);

    if (collection.executionMode !== "on_chain") {
      throw createHttpError(409, "This collection uses demo minting and does not need a TON transaction");
    }

    assertTonNftContractReadyForMint(collection);

    const publishedConfig = getPublishedCollectionConfig(collection);
    const collectionSummary = publishedConfig ? buildPublishedCollectionSummary(collection, publishedConfig) : null;
    const activePhase = getActivePublishedPhase(collection, publishedConfig);

    if ((collectionSummary?.status ?? collection.status) === "Upcoming") {
      throw createHttpError(409, "This drop is not live yet");
    }

    if ((collectionSummary?.status ?? collection.status) === "Sold Out" || collection.minted >= collection.totalSupply) {
      throw createHttpError(409, "This collection is sold out");
    }

    if (!activePhase) {
      throw createHttpError(409, "Mint is not active right now");
    }

    const remainingSupply = Math.max(0, collection.totalSupply - collection.minted);

    if (normalizedQuantity > remainingSupply) {
      throw createHttpError(400, `Only ${remainingSupply} item${remainingSupply === 1 ? "" : "s"} left in supply`);
    }

    const remainingPhaseSupply = publishedConfig ? getRemainingPhaseSupply(collection, activePhase) : remainingSupply;

    if (normalizedQuantity > remainingPhaseSupply) {
      throw createHttpError(400, `Only ${remainingPhaseSupply} item${remainingPhaseSupply === 1 ? "" : "s"} left in the active phase`);
    }

    const walletMintedCount = getPhaseWalletMintCount(collection, activePhase.id, sessionRecord);
    const allowlistWalletLimit = getAllowlistPhaseWalletLimit(sessionRecord, publishedConfig, activePhase);

    if (publishedConfig && activePhase.access === "allowlist" && allowlistWalletLimit === null) {
      throw createHttpError(403, "This wallet is not eligible for the current allowlist phase");
    }

    const phaseWalletLimit = getPhaseWalletLimit(activePhase, collection);
    const effectiveWalletLimit = allowlistWalletLimit === null ? phaseWalletLimit : Math.min(phaseWalletLimit, allowlistWalletLimit);
    const remainingPerWallet = Math.max(0, effectiveWalletLimit - walletMintedCount);

    if (remainingPerWallet <= 0) {
      throw createHttpError(409, "Wallet limit reached for this collection");
    }

    if (normalizedQuantity > remainingPerWallet) {
      throw createHttpError(400, `You can mint ${remainingPerWallet} more item${remainingPerWallet === 1 ? "" : "s"} with this wallet`);
    }

    const mintPriceTon = publishedConfig ? normalizeTonValue(activePhase.priceTon, collection.priceTon) : collection.priceTon;
    const amountTon = Number((normalizedQuantity * mintPriceTon).toFixed(9));
    const amountNano = tonToNanoString(amountTon);
    const treasuryAddress = getConfiguredTonTreasuryAddress(collection);
    const orderId = randomUUID().replace(/-/g, "");
    const comment = buildTonMintComment(collection.id, orderId);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TON_MINT_ORDER_TTL_MS);
    const tonMintOrders = {
      ...pruneTonMintOrders(getCollectionTonMintOrders(collection)),
      [orderId]: {
        id: orderId,
        collectionId: collection.id,
        phaseId: activePhase.id,
        walletAddress: walletKey,
        quantity: normalizedQuantity,
        amountTon,
        amountNano,
        treasuryAddress,
        comment,
        network: getTonNetwork(),
        status: "prepared",
        createdAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
      },
    };

    await tx.collection.update({
      where: { id: collection.id },
      data: {
        options: {
          ...collection.options,
          tonMintOrders,
        },
      },
    });

    return {
      order: tonMintOrders[orderId],
      transaction: {
        validUntil: Math.floor(expiresAt.getTime() / 1000),
        messages: [
          {
            address: treasuryAddress,
            amount: amountNano,
            payload: buildTonCommentPayload(comment),
          },
        ],
      },
    };
  }));

  return prepared;
}

export async function confirmMintTransaction(collectionId, input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const walletKey = getSessionMintWalletKey(sessionRecord);
  const orderId = normalizeOptionalString(input?.orderId);
  const txBoc = normalizeOptionalString(input?.boc ?? input?.txBoc);

  if (!sessionRecord?.connected || !walletKey) {
    throw createHttpError(401, "Connect a TON wallet before minting");
  }

  if (!orderId) {
    throw createHttpError(400, "Mint order id is required");
  }

  if (!txBoc) {
    throw createHttpError(400, "Wallet transaction BOC is required");
  }

  const quantity = Math.floor(Number(input?.quantity));
  const collectionRecord = await prisma.collection.findUnique({
    where: { id: String(collectionId) },
  });

  if (!collectionRecord) {
    throw createHttpError(404, "Collection not found");
  }

  const collection = buildPersistedCollection(collectionRecord);
  const order = getCollectionTonMintOrders(collection)[orderId];

  if (!order) {
    throw createHttpError(404, "TON mint order not found or expired");
  }

  if (!tonAddressesMatch(order.walletAddress, walletKey)) {
    throw createHttpError(403, "TON mint order belongs to another wallet");
  }

  if (order.status === "confirmed") {
    throw createHttpError(409, "TON mint order is already confirmed");
  }

  const expiresAtMs = Date.parse(String(order.expiresAt ?? ""));

  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    throw createHttpError(409, "TON mint order expired. Create a new mint transaction");
  }

  const paymentVerification = await verifyTonMintPayment(order);

  return mintCollection(collectionId, quantity, sessionId, {
    paymentOrderId: orderId,
    txBoc,
    paymentVerification,
  });
}

export async function mintCollection(collectionId, quantity, sessionId, options = {}) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const walletKey = getSessionMintWalletKey(sessionRecord);

  if (!sessionRecord?.connected || !walletKey) {
    throw createHttpError(401, "Connect a TON wallet before minting");
  }

  const normalizedQuantity = Math.floor(Number(quantity));

  if (!Number.isFinite(normalizedQuantity) || normalizedQuantity <= 0) {
    throw createHttpError(400, "Mint quantity must be greater than zero");
  }
  const transactionResult = await runTransactionWithRetry(async () => prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT "id"
      FROM "Collection"
      WHERE "id" = ${String(collectionId)}
      FOR UPDATE
    `;

    if (!Array.isArray(lockedRows) || lockedRows.length === 0) {
      throw createHttpError(404, "Collection not found");
    }

    const collectionRecord = await tx.collection.findUnique({
      where: { id: String(collectionId) },
    });

    if (!collectionRecord) {
      throw createHttpError(404, "Collection not found");
    }

    const collection = buildPersistedCollection(collectionRecord);
    assertTonNftContractReadyForMint(collection);
    const publishedConfig = getPublishedCollectionConfig(collection);
    const collectionSummary = publishedConfig ? buildPublishedCollectionSummary(collection, publishedConfig) : null;
    const activePhase = getActivePublishedPhase(collection, publishedConfig);

    if ((collectionSummary?.status ?? collection.status) === "Upcoming") {
      throw createHttpError(409, "This drop is not live yet");
    }

    if ((collectionSummary?.status ?? collection.status) === "Sold Out" || collection.minted >= collection.totalSupply) {
      throw createHttpError(409, "This collection is sold out");
    }

    if (!activePhase) {
      throw createHttpError(409, "Mint is not active right now");
    }

    const remainingSupply = Math.max(0, collection.totalSupply - collection.minted);

    if (normalizedQuantity > remainingSupply) {
      throw createHttpError(400, `Only ${remainingSupply} item${remainingSupply === 1 ? "" : "s"} left in supply`);
    }

    const remainingPhaseSupply = publishedConfig ? getRemainingPhaseSupply(collection, activePhase) : remainingSupply;

    if (normalizedQuantity > remainingPhaseSupply) {
      throw createHttpError(400, `Only ${remainingPhaseSupply} item${remainingPhaseSupply === 1 ? "" : "s"} left in the active phase`);
    }

    const mintLedger = getCollectionMintLedger(collection);
    const phaseMintLedgers = getCollectionPhaseMintLedgers(collection);
    const phaseMintLedger = getCollectionPhaseMintLedger(collection, activePhase.id);
    const collectionWalletMintedCount = getCollectionWalletMintCount(collection, sessionRecord);
    const walletMintedCount = getPhaseWalletMintCount(collection, activePhase.id, sessionRecord);
    const allowlistWalletLimit = getAllowlistPhaseWalletLimit(sessionRecord, publishedConfig, activePhase);

    if (publishedConfig && activePhase.access === "allowlist" && allowlistWalletLimit === null) {
      throw createHttpError(403, "This wallet is not eligible for the current allowlist phase");
    }

    const phaseWalletLimit = getPhaseWalletLimit(activePhase, collection);
    const effectiveWalletLimit = allowlistWalletLimit === null ? phaseWalletLimit : Math.min(phaseWalletLimit, allowlistWalletLimit);
    const remainingPerWallet = Math.max(0, effectiveWalletLimit - walletMintedCount);

    if (remainingPerWallet <= 0) {
      throw createHttpError(409, "Wallet limit reached for this collection");
    }

    if (normalizedQuantity > remainingPerWallet) {
      throw createHttpError(400, `You can mint ${remainingPerWallet} more item${remainingPerWallet === 1 ? "" : "s"} with this wallet`);
    }

    const mintPriceTon = publishedConfig ? normalizeTonValue(activePhase.priceTon, collection.priceTon) : collection.priceTon;
    const paymentOrderId = normalizeOptionalString(options?.paymentOrderId);
    const txBoc = normalizeOptionalString(options?.txBoc);
    let confirmedTonOrder = null;

    if (collection.executionMode === "on_chain") {
      if (!paymentOrderId) {
        throw createHttpError(409, "Prepare and send a TON wallet transaction before confirming this mint");
      }

      if (!txBoc) {
        throw createHttpError(400, "Wallet transaction BOC is required");
      }

      const tonMintOrders = getCollectionTonMintOrders(collection);
      const preparedOrder = tonMintOrders[paymentOrderId];

      if (!preparedOrder) {
        throw createHttpError(404, "TON mint order not found or expired");
      }

      if (preparedOrder.status === "confirmed") {
        throw createHttpError(409, "TON mint order is already confirmed");
      }

      const expiresAtMs = Date.parse(String(preparedOrder.expiresAt ?? ""));

      if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
        throw createHttpError(409, "TON mint order expired. Create a new mint transaction");
      }

      const expectedAmountNano = tonToNanoString(normalizedQuantity * mintPriceTon);

      if (
        String(preparedOrder.collectionId) !== String(collection.id)
        || !tonAddressesMatch(preparedOrder.walletAddress, walletKey)
        || Number(preparedOrder.quantity) !== normalizedQuantity
        || String(preparedOrder.amountNano) !== expectedAmountNano
        || String(preparedOrder.phaseId) !== String(activePhase.id)
      ) {
        throw createHttpError(409, "TON mint order does not match the current mint request");
      }

      const paymentVerification = options?.paymentVerification;
      const verificationDisabled = paymentVerification?.provider === "disabled";

      if (
        !paymentVerification
        || String(paymentVerification.orderId) !== String(preparedOrder.id)
        || (!paymentVerification.verified && !verificationDisabled)
      ) {
        throw createHttpError(409, "TON payment verification is required before confirming this mint");
      }

      confirmedTonOrder = preparedOrder;
    }

    const nextMinted = collection.minted + normalizedQuantity;
    const nextRevenueTon = collection.revenueTon + normalizedQuantity * mintPriceTon;
    const nextAvailableTon = collection.availableTon + normalizedQuantity * mintPriceTon * 0.8;
    const nextWalletMintedCount = walletMintedCount + normalizedQuantity;
    const nextCollectionWalletMintedCount = collectionWalletMintedCount + normalizedQuantity;
    const isNewHolder = collectionWalletMintedCount === 0;
    const nextHolders = collection.holders + (isNewHolder ? 1 : 0);
    const tokenIds = Array.from({ length: normalizedQuantity }, (_, index) => formatTokenId(collection.minted + index + 1));
    const currentOnChainFulfillments = getCollectionOnChainFulfillments(collection);
    const newOnChainFulfillments = collection.kind === "nft" && collection.executionMode === "on_chain"
      ? tokenIds.map((tokenId, index) => {
          const itemIndex = collection.minted + index;
          return {
            id: randomUUID().replace(/-/g, ""),
            collectionId: collection.id,
            paymentOrderId,
            walletAddress: walletKey,
            walletLabel: shortenWalletLabel(walletKey),
            tokenId,
            itemIndex,
            itemContentPath: `${itemIndex}.json`,
            amountTon: Number((mintPriceTon).toFixed(9)),
            status: "pending",
            createdAt: new Date().toISOString(),
          };
        })
      : [];
    const nextActivity = [
      ...tokenIds.map((tokenId) => ({
        wallet: shortenWalletLabel(walletKey),
        time: "1m",
        id: tokenId,
      })),
      ...collection.activity,
    ].slice(0, 12);
    const nextOptions = {
      ...collection.options,
      mintLedger: {
        ...mintLedger,
        [walletKey]: nextCollectionWalletMintedCount,
      },
      phaseMintLedger: {
        ...phaseMintLedgers,
        [activePhase.id]: {
          ...phaseMintLedger,
          [walletKey]: nextWalletMintedCount,
        },
      },
      ...(newOnChainFulfillments.length > 0
        ? {
            onChainFulfillments: [
              ...currentOnChainFulfillments,
              ...newOnChainFulfillments,
            ].slice(-500),
          }
        : {}),
    };

    if (confirmedTonOrder) {
      nextOptions.tonMintOrders = {
        ...pruneTonMintOrders(getCollectionTonMintOrders(collection)),
        [confirmedTonOrder.id]: {
          ...confirmedTonOrder,
          status: "confirmed",
          confirmedAt: new Date().toISOString(),
          txBocHash: hashTonTransactionBoc(txBoc),
          paymentVerification: options.paymentVerification,
        },
      };
    }
    const nextAnalytics = {
      ...collection.analytics,
      summary: updateAnalyticsSummary(
        {
          ...collection,
          minted: nextMinted,
          revenueTon: nextRevenueTon,
        },
        nextHolders,
      ),
    };

    let nextSalePhases = clone(collection.salePhases);
    let nextStatus = collection.status;
    let nextTimeLeft = collection.timeLeft;
    let nextPriceTon = collection.priceTon;
    let nextMaxPerWallet = collection.maxPerWallet;
    let nextAllowlist = clone(collection.allowlist);
    let nextPublishedConfig = collection.publishedConfig ? clone(collection.publishedConfig) : null;
    let nextDraftConfig = collection.draftConfig ? clone(collection.draftConfig) : null;

    if (publishedConfig) {
      nextPublishedConfig = clone(publishedConfig);
      nextPublishedConfig.salePhases = nextPublishedConfig.salePhases.map((phase) => {
        if (phase.id !== activePhase.id) {
          return phase;
        }

        return {
          ...phase,
          minted: normalizeIntegerValue(phase.minted, 0, 0) + normalizedQuantity,
          status: phase.status,
          price: formatTonDisplay(phase.priceTon),
        };
      });
      nextPublishedConfig.updatedAt = new Date().toISOString();
      nextDraftConfig = syncDraftMintedCounts(collection.draftConfig ?? publishedConfig, nextPublishedConfig);
      const nextSummary = buildPublishedCollectionSummary(
        {
          ...collection,
          minted: nextMinted,
          totalSupply: collection.totalSupply,
        },
        nextPublishedConfig,
      );

      nextSalePhases = nextSummary.salePhases;
      nextStatus = nextSummary.status;
      nextTimeLeft = nextSummary.timeLeft;
      nextPriceTon = nextSummary.priceTon;
      nextMaxPerWallet = nextSummary.maxPerWallet;
      nextAllowlist = nextSummary.allowlist;
    } else {
      const activePhaseIndex = collection.salePhases.findIndex((phase) => phase.status === "Active");

      nextSalePhases = collection.salePhases.map((phase, index) => {
        if (index !== activePhaseIndex) {
          return phase;
        }

        return {
          ...phase,
          minted: Number(phase.minted || 0) + normalizedQuantity,
          status: nextMinted >= collection.totalSupply ? "Ended" : phase.status,
        };
      });
      nextStatus = nextMinted >= collection.totalSupply ? "Sold Out" : collection.status;
      nextTimeLeft = nextStatus === "Sold Out" ? "Sold out" : collection.timeLeft;
    }

    const updatedRecord = await tx.collection.update({
      where: { id: collection.id },
      data: {
        minted: nextMinted,
        holders: nextHolders,
        revenueTon: nextRevenueTon,
        availableTon: nextAvailableTon,
        status: nextStatus,
        priceTon: nextPriceTon,
        timeLeft: nextTimeLeft,
        maxPerWallet: nextMaxPerWallet,
        salePhases: clone(nextSalePhases),
        allowlist: clone(nextAllowlist),
        draftConfig: nextDraftConfig ? clone(nextDraftConfig) : null,
        publishedConfig: nextPublishedConfig ? clone(nextPublishedConfig) : null,
        activity: clone(nextActivity),
        options: clone(nextOptions),
        analytics: clone(nextAnalytics),
      },
    });

    return {
      updatedRecord,
      totalTon: Number((normalizedQuantity * mintPriceTon).toFixed(4)),
      tokenIds,
      nextWalletMintedCount,
      nextMaxPerWallet: effectiveWalletLimit,
    };
  }));

  const updatedCollection = buildPersistedCollection(transactionResult.updatedRecord);

  return {
    collection: await enrichCollectionDetailWithPreviewItems(buildCollectionDetail(updatedCollection, sessionRecord), updatedCollection.id),
    receipt: {
      mintedCount: normalizedQuantity,
      totalTon: transactionResult.totalTon,
      tokenIds: transactionResult.tokenIds,
      walletAddress: sessionRecord.walletAddress,
      remainingSupply: Math.max(0, updatedCollection.totalSupply - updatedCollection.minted),
      remainingPerWallet: Math.max(0, transactionResult.nextMaxPerWallet - transactionResult.nextWalletMintedCount),
    },
  };
}

async function applyCollectionPublishInTransaction(tx, collection, draftConfig, generateImportJobRecord = null, preparedGenerateArtifacts = null) {
  const currentPublishedConfig = getPublishedCollectionConfig(collection);
  validatePublishedPhaseMutations(draftConfig, currentPublishedConfig);

  if (draftConfig.totalSupply < collection.minted) {
    throw createHttpError(409, "Total supply cannot be lower than the number of items already minted");
  }

  const publishedPhaseMintedById = new Map((currentPublishedConfig?.salePhases ?? []).map((phase) => [phase.id, normalizeIntegerValue(phase.minted, 0, 0)]));
  const nextPublishedConfig = normalizeCollectionConfig({
    ...draftConfig,
    salePhases: draftConfig.salePhases.map((phase) => ({
      ...phase,
      minted: publishedPhaseMintedById.has(phase.id) ? publishedPhaseMintedById.get(phase.id) : normalizeIntegerValue(phase.minted, 0, 0),
    })),
  }, {
    ...collection,
    totalSupply: draftConfig.totalSupply,
    maxPerWallet: draftConfig.maxPerWallet,
    options: {
      ...collection.options,
      ...draftConfig.options,
    },
  });
  const collectionShadow = {
    ...collection,
    name: draftConfig.name,
    symbol: draftConfig.symbol,
    description: draftConfig.description,
    totalSupply: draftConfig.totalSupply,
    priceTon: draftConfig.priceTon,
    maxPerWallet: draftConfig.maxPerWallet,
    royaltyPercent: draftConfig.royaltyPercent,
    websiteUrl: draftConfig.websiteUrl ?? collection.websiteUrl,
    telegramUrl: draftConfig.telegramUrl ?? collection.telegramUrl,
    options: {
      ...collection.options,
      ...draftConfig.options,
    },
  };
  const publishedSummary = buildPublishedCollectionSummary(collectionShadow, nextPublishedConfig);
  const nextOptions = {
    ...collection.options,
    ...draftConfig.options,
  };

  if (collection.options?.mintLedger) {
    nextOptions.mintLedger = clone(collection.options.mintLedger);
  }

  if (collection.options?.phaseMintLedger) {
    nextOptions.phaseMintLedger = clone(collection.options.phaseMintLedger);
  }

  if (publishedSummary.status === "Closed" && collection.minted < draftConfig.totalSupply) {
    throw createHttpError(400, "Published config must include at least one active or upcoming sale phase");
  }

  const syncedDraftConfig = syncDraftMintedCounts(draftConfig, nextPublishedConfig);
  let updatedRecord = await tx.collection.update({
    where: { id: collection.id },
    data: {
      name: draftConfig.name,
      symbol: draftConfig.symbol,
      description: draftConfig.description,
      totalSupply: draftConfig.totalSupply,
      royaltyPercent: draftConfig.royaltyPercent,
      priceTon: publishedSummary.priceTon,
      maxPerWallet: publishedSummary.maxPerWallet,
      websiteUrl: draftConfig.websiteUrl ?? collection.websiteUrl,
      telegramUrl: draftConfig.telegramUrl ?? collection.telegramUrl,
      options: clone(nextOptions),
      draftConfig: clone(syncedDraftConfig),
      publishedConfig: clone(nextPublishedConfig),
      salePhases: clone(publishedSummary.salePhases),
      allowlist: clone(publishedSummary.allowlist),
      status: publishedSummary.status,
      timeLeft: publishedSummary.timeLeft,
      configVersion: collection.configVersion + 1,
      publishedAt: new Date(),
    },
  });

  let previousPreviewStorageKeys = [];

  if (draftConfig.mode === "generate" && generateImportJobRecord && preparedGenerateArtifacts) {
    const replacementResult = await replaceCollectionGeneratedItems(tx, collection.id, generateImportJobRecord, preparedGenerateArtifacts);
    updatedRecord = replacementResult.updatedRecord;
    previousPreviewStorageKeys = replacementResult.previousPreviewStorageKeys;
  }

  return {
    collection: buildPersistedCollection(updatedRecord),
    previousPreviewStorageKeys,
  };
}

async function processPublishJob(jobId) {
  if (publishJobsInFlight.has(jobId)) {
    return;
  }

  publishJobsInFlight.add(jobId);

  let preparedGenerateArtifacts = null;
  let publishJobRecord = null;

  try {
    publishJobRecord = await prisma.publishJob.findUnique({
      where: { id: String(jobId) },
    });

    if (!publishJobRecord || publishJobRecord.status === "completed" || publishJobRecord.status === "canceled") {
      return;
    }

    const collection = await findCollection(publishJobRecord.collectionId);
    const draftConfig = getEffectiveDraftConfig(collection);
    let generateImportJobRecord = null;

    await prisma.publishJob.update({
      where: { id: publishJobRecord.id },
      data: {
        status: "running",
        progress: 10,
        startedAt: publishJobRecord.startedAt ?? new Date(),
        error: null,
      },
    });

    if (publishJobRecord.expectedVersion !== collection.configVersion) {
      throw createHttpError(409, "Publish job is stale because the collection config changed");
    }

    if (draftConfig.mode === "generate") {
      generateImportJobRecord = await prisma.importJob.findFirst({
        where: {
          collectionId: collection.id,
          mode: "generate",
          status: "completed",
        },
        orderBy: { createdAt: "desc" },
      });

      if (!generateImportJobRecord) {
        throw createHttpError(409, "Generate publish requires a completed generate import job");
      }

      preparedGenerateArtifacts = await prepareGeneratedCollectionArtifacts(generateImportJobRecord, draftConfig);

      await prisma.publishJob.update({
        where: { id: publishJobRecord.id },
        data: {
          progress: 70,
        },
      });
    }

    const latestBeforeCommit = await prisma.publishJob.findUnique({
      where: { id: publishJobRecord.id },
    });

    if (!latestBeforeCommit || latestBeforeCommit.status === "canceled") {
      await prisma.publishJob.update({
        where: { id: publishJobRecord.id },
        data: {
          status: "canceled",
          finishedAt: new Date(),
        },
      }).catch(() => {});
      return;
    }

    const transactionResult = await runTransactionWithRetry(async () => prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw`
        SELECT "id"
        FROM "Collection"
        WHERE "id" = ${String(collection.id)}
        FOR UPDATE
      `;

      if (!Array.isArray(lockedRows) || lockedRows.length === 0) {
        throw createHttpError(404, "Collection not found");
      }

      const lockedCollectionRecord = await tx.collection.findUnique({
        where: { id: String(collection.id) },
      });

      if (!lockedCollectionRecord) {
        throw createHttpError(404, "Collection not found");
      }

      const lockedCollection = buildPersistedCollection(lockedCollectionRecord);

      if (publishJobRecord.expectedVersion !== lockedCollection.configVersion) {
        throw createHttpError(409, "Publish job is stale because the collection config changed");
      }

      return applyCollectionPublishInTransaction(
        tx,
        lockedCollection,
        getEffectiveDraftConfig(lockedCollection),
        generateImportJobRecord,
        preparedGenerateArtifacts,
      );
    }));

    if (transactionResult.previousPreviewStorageKeys.length > 0) {
      await Promise.all(transactionResult.previousPreviewStorageKeys.map((storageKey) => deleteStoredObject(storageKey)));
    }

    await prisma.publishJob.update({
      where: { id: publishJobRecord.id },
      data: {
        status: "completed",
        progress: 100,
        resultSummary: {
          collectionId: transactionResult.collection.id,
          configVersion: transactionResult.collection.configVersion,
          status: transactionResult.collection.status,
          totalSupply: transactionResult.collection.totalSupply,
        },
        finishedAt: new Date(),
        error: null,
      },
    });
  } catch (error) {
    if (preparedGenerateArtifacts) {
      await Promise.all(preparedGenerateArtifacts.previewAssets.map((asset) => deleteStoredObject(asset.previewStorageKey)));
    }

    const latestJobState = publishJobRecord
      ? await prisma.publishJob.findUnique({
          where: { id: publishJobRecord.id },
        }).catch(() => null)
      : null;

    await prisma.publishJob.update({
      where: { id: String(jobId) },
      data: latestJobState?.status === "canceled"
        ? {
            status: "canceled",
            finishedAt: new Date(),
          }
        : {
            status: "failed",
            progress: 100,
            error: error instanceof Error ? error.message : String(error ?? "Publish failed"),
            finishedAt: new Date(),
          },
    }).catch(() => {});
  } finally {
    publishJobsInFlight.delete(jobId);
  }
}

async function reclaimStalePublishJobs() {
  const staleThreshold = new Date(Date.now() - PUBLISH_JOB_STALE_MS);

  await prisma.publishJob.updateMany({
    where: {
      status: "running",
      updatedAt: {
        lt: staleThreshold,
      },
    },
    data: {
      status: "failed",
      progress: 100,
      error: "Publish job timed out and was marked as failed",
      finishedAt: new Date(),
    },
  });

  await prisma.publishJob.updateMany({
    where: {
      status: "pending",
      createdAt: {
        lt: staleThreshold,
      },
    },
    data: {
      status: "failed",
      progress: 100,
      error: "Publish job expired before it could start",
      finishedAt: new Date(),
    },
  });
}

async function pumpPublishJobs() {
  recordWorkerHeartbeat("publish");

  if (publishJobsInFlight.size > 0) {
    return;
  }

  await reclaimStalePublishJobs();

  const nextJob = await prisma.publishJob.findFirst({
    where: {
      status: {
        in: ["pending", "running"],
      },
    },
    orderBy: { createdAt: "asc" },
  });

  if (!nextJob) {
    return;
  }

  void processPublishJob(nextJob.id);
}

async function reclaimStaleStickerGenerationJobs() {
  const staleThreshold = new Date(Date.now() - STICKER_GENERATION_STALE_MS);

  await prisma.stickerGenerationJob.updateMany({
    where: {
      status: "running",
      updatedAt: { lt: staleThreshold },
    },
    data: {
      status: "failed",
      errorsJson: ["Sticker generation timed out and was marked as failed"],
    },
  });

  await prisma.stickerGenerationJob.updateMany({
    where: {
      status: "pending",
      createdAt: { lt: staleThreshold },
    },
    data: {
      status: "failed",
      errorsJson: ["Sticker generation expired before it could start"],
    },
  });
}

async function pumpStickerGenerationJobsLoop() {
  recordWorkerHeartbeat("stickerGen");
  await reclaimStaleStickerGenerationJobs();

  if (stickerGenerationJobsInFlight.size > 0) {
    return;
  }

  const nextJob = await prisma.stickerGenerationJob.findFirst({
    where: { status: { in: ["pending", "running"] } },
    orderBy: { createdAt: "asc" },
  });

  if (!nextJob) {
    return;
  }

  pumpStickerGenerationJob(nextJob.id);
}

async function reclaimStaleStickerClaims() {
  const staleThreshold = new Date(Date.now() - STICKER_CLAIM_LOCK_MS);

  // Reset creating claims that have been stuck past the lock window back to
  // pending so the next worker tick can pick them up (unless attempts exhausted).
  await prisma.stickerPackClaim.updateMany({
    where: {
      status: "creating",
      OR: [
        { lockedAt: { lt: staleThreshold } },
        { lockedAt: null, updatedAt: { lt: staleThreshold } },
      ],
      attempts: { lt: STICKER_CLAIM_MAX_ATTEMPTS },
    },
    data: {
      status: "pending",
      lockedAt: null,
    },
  });

  // Fail claims that have exhausted attempts while still stuck in creating.
  await prisma.stickerPackClaim.updateMany({
    where: {
      status: "creating",
      attempts: { gte: STICKER_CLAIM_MAX_ATTEMPTS },
      OR: [
        { lockedAt: { lt: staleThreshold } },
        { lockedAt: null, updatedAt: { lt: staleThreshold } },
      ],
    },
    data: {
      status: "failed",
      lockedAt: null,
      errorMessage: "Sticker claim exceeded max attempts",
    },
  });
}

async function pumpStickerClaimJobsLoop() {
  recordWorkerHeartbeat("claim");
  await reclaimStaleStickerClaims();

  if (stickerClaimJobsInFlight.size >= 2) {
    return;
  }

  const nextClaim = await prisma.stickerPackClaim.findFirst({
    where: {
      status: "pending",
      attempts: { lt: STICKER_CLAIM_MAX_ATTEMPTS },
    },
    orderBy: { createdAt: "asc" },
  });

  if (!nextClaim) {
    return;
  }

  pumpStickerClaimJob(nextClaim.id);
}

function pumpStickerClaimJob(claimId) {
  const normalizedClaimId = String(claimId);

  if (stickerClaimJobsInFlight.has(normalizedClaimId)) {
    return;
  }

  stickerClaimJobsInFlight.add(normalizedClaimId);
  void (async () => {
    try {
      await processStickerClaimJob(normalizedClaimId);
    } catch (error) {
      // Swallow; per-claim failures are recorded on the claim row itself.
      if (process.env.NODE_ENV !== "production") {
        console.error("[stickerClaimWorker]", error);
      }
    } finally {
      stickerClaimJobsInFlight.delete(normalizedClaimId);
    }
  })();
}

async function processStickerClaimJob(claimId) {
  // Atomic claim acquisition: only transition pending → creating for a row
  // that has not been locked. Concurrent workers cannot grab the same claim.
  const acquired = await prisma.stickerPackClaim.updateMany({
    where: {
      id: String(claimId),
      status: "pending",
    },
    data: {
      status: "creating",
      lockedAt: new Date(),
      attempts: { increment: 1 },
    },
  });

  if (acquired.count !== 1) {
    return;
  }

  try {
    await processStickerClaimInternal(String(claimId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sticker claim failed";
    await prisma.stickerPackClaim.update({
      where: { id: String(claimId) },
      data: {
        status: "failed",
        errorMessage: message,
        lockedAt: null,
      },
    }).catch(() => {});
  }
}

export async function startBackgroundWorkers() {
  if (!publishWorkerStarted) {
    publishWorkerStarted = true;
    void pumpPublishJobs();
    setInterval(() => {
      void pumpPublishJobs();
    }, 1500);
  }

  if (!stickerWorkersStarted) {
    stickerWorkersStarted = true;

    void pumpStickerGenerationJobsLoop();
    setInterval(() => {
      void pumpStickerGenerationJobsLoop().catch(() => {});
    }, 15_000);

    void pumpStickerClaimJobsLoop();
    setInterval(() => {
      void pumpStickerClaimJobsLoop().catch(() => {});
    }, 10_000);
  }
}

export async function getPublishJob(jobId, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const publishJobRecord = await getPublishJobRecordWithCollection(jobId);
  await assertPublishJobAccess(sessionRecord, publishJobRecord, "You do not have access to this publish job");

  return {
    job: buildPublishJob(publishJobRecord),
    collection: publishJobRecord.collection ? await enrichManageCollectionWithPreviewItems(buildPersistedCollection(publishJobRecord.collection)) : null,
  };
}

export async function retryPublishJob(jobId, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const publishJobRecord = await getPublishJobRecordWithCollection(jobId);
  const collection = await assertPublishJobAccess(sessionRecord, publishJobRecord, "You do not have access to this publish job");

  if (!["failed", "canceled"].includes(publishJobRecord.status)) {
    throw createHttpError(409, "Only failed or canceled publish jobs can be retried");
  }

  const activePublishJob = await getActivePublishJobRecord(collection.id);

  if (activePublishJob) {
    return {
      job: buildPublishJob(activePublishJob),
      collection: await enrichManageCollectionWithPreviewItems(collection),
    };
  }

  const queuedJob = await enqueuePublishJob(collection, sessionRecord, collection.configVersion);

  return {
    job: queuedJob,
    collection: await enrichManageCollectionWithPreviewItems(collection),
  };
}

export async function cancelPublishJob(jobId, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const publishJobRecord = await getPublishJobRecordWithCollection(jobId);
  const collection = await assertPublishJobAccess(sessionRecord, publishJobRecord, "You do not have access to this publish job");

  if (!["pending", "running"].includes(publishJobRecord.status)) {
    throw createHttpError(409, "Only pending or running publish jobs can be canceled");
  }

  const updatedJob = await prisma.publishJob.update({
    where: { id: publishJobRecord.id },
    data: {
      status: "canceled",
      finishedAt: new Date(),
      error: null,
    },
  });

  return {
    job: buildPublishJob(updatedJob),
    collection: await enrichManageCollectionWithPreviewItems(collection),
  };
}

export async function getManageCollection(collectionId, sessionId) {
  const sessionRecord = await getSessionRecord(sessionId);
  const collection = await findCollection(collectionId);
  assertCollectionAccess(sessionRecord, collection, "You cannot manage this collection");
  return enrichManageCollectionWithPreviewItems(collection);
}

export async function updateCollectionConfig(collectionId, payload, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const currentCollection = await findCollection(collectionId);
  assertCollectionAccess(sessionRecord, currentCollection, "You cannot edit this collection configuration");
  const activePublishJob = await getActivePublishJobRecord(collectionId);

  if (activePublishJob) {
    throw createHttpError(409, "A publish job is already running for this collection");
  }

  const expectedVersion = parseExpectedConfigVersion(payload?.expectedVersion);

  const transactionResult = await runTransactionWithRetry(async () => prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT "id"
      FROM "Collection"
      WHERE "id" = ${String(collectionId)}
      FOR UPDATE
    `;

    if (!Array.isArray(lockedRows) || lockedRows.length === 0) {
      throw createHttpError(404, "Collection not found");
    }

    const collectionRecord = await tx.collection.findUnique({
      where: { id: String(collectionId) },
    });

    if (!collectionRecord) {
      throw createHttpError(404, "Collection not found");
    }

    const collection = buildPersistedCollection(collectionRecord);
    assertCollectionAccess(sessionRecord, collection, "You cannot edit this collection configuration");

    if (expectedVersion !== collection.configVersion) {
      throw createHttpError(409, "Collection config is outdated. Reload the editor before saving again.");
    }

    const baseDraftConfig = getEffectiveDraftConfig(collection);
    const nextDraftConfig = normalizeCollectionConfig({
      ...baseDraftConfig,
      ...clone(payload ?? {}),
      options: {
        ...baseDraftConfig.options,
        ...(payload?.options ?? {}),
      },
      traits: Array.isArray(payload?.traits) ? payload.traits : baseDraftConfig.traits,
      allowlistSegments: Array.isArray(payload?.allowlistSegments) ? payload.allowlistSegments : baseDraftConfig.allowlistSegments,
      salePhases: Array.isArray(payload?.salePhases) ? payload.salePhases : baseDraftConfig.salePhases,
    }, collection);
    const publishedConfig = getPublishedCollectionConfig(collection);
    const syncedDraftConfig = publishedConfig
      ? syncDraftMintedCounts(nextDraftConfig, publishedConfig)
      : nextDraftConfig;
    const updatedRecord = await tx.collection.update({
      where: { id: collection.id },
      data: {
        draftConfig: clone(syncedDraftConfig),
        configVersion: collection.configVersion + 1,
      },
    });

    return buildPersistedCollection(updatedRecord);
  }));

  return enrichManageCollectionWithPreviewItems(transactionResult);
}

export async function publishCollectionConfig(collectionId, payload, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const currentCollection = await findCollection(collectionId);
  assertCollectionAccess(sessionRecord, currentCollection, "You cannot publish this collection configuration");
  const expectedVersion = parseExpectedConfigVersion(payload?.expectedVersion);
  const activePublishJob = await getActivePublishJobRecord(collectionId);

  if (activePublishJob) {
    return {
      job: buildPublishJob(activePublishJob),
      collection: await enrichManageCollectionWithPreviewItems(currentCollection),
    };
  }

  if (expectedVersion !== currentCollection.configVersion) {
    throw createHttpError(409, "Collection config is outdated. Reload the editor before publishing.");
  }

  const publishJob = await enqueuePublishJob(currentCollection, sessionRecord, expectedVersion);

  return {
    job: publishJob,
    collection: await enrichManageCollectionWithPreviewItems(currentCollection),
  };
}

async function enqueuePublishJob(collection, sessionRecord, expectedVersion) {
  const existingPublishJob = await getActivePublishJobRecord(collection.id);

  if (existingPublishJob) {
    return buildPublishJob(existingPublishJob);
  }

  const publishJobRecord = await prisma.publishJob.create({
    data: {
      id: randomUUID(),
      collectionId: collection.id,
      ownerUserId: sessionRecord?.telegramUserId ?? null,
      ownerWalletAddress: sessionRecord?.walletAddressRaw ?? sessionRecord?.walletAddress ?? null,
      status: "pending",
      progress: 0,
      expectedVersion,
      resultSummary: {},
    },
  });

  void pumpPublishJobs();
  return buildPublishJob(publishJobRecord);
}

export async function replaceAllowlist(collectionId, entries, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const collection = await findCollection(collectionId);
  assertCollectionAccess(sessionRecord, collection, "You cannot edit this collection allowlist");
  const allowlist = entries
    .map((entry) => ({
      address: String(entry.address ?? "").trim(),
      limit: Math.max(1, Number(entry.limit ?? 1)),
    }))
    .filter((entry) => entry.address);
  const draftConfig = getEffectiveDraftConfig(collection);
  const publishedConfig = getPublishedCollectionConfig(collection);

  if (draftConfig.allowlistSegments.length > 1 || (publishedConfig?.allowlistSegments.length ?? 0) > 1) {
    throw createHttpError(409, "This collection uses segmented allowlists. Edit it from the collection config editor.");
  }

  const segmentId = publishedConfig?.allowlistSegments[0]?.id ?? draftConfig.allowlistSegments[0]?.id ?? "segment-main";
  const segmentName = publishedConfig?.allowlistSegments[0]?.name ?? draftConfig.allowlistSegments[0]?.name ?? "Main allowlist";
  const nextSegments = allowlist.length > 0 ? [{ id: segmentId, name: segmentName, entries: allowlist }] : [];
  const nextDraftConfig = normalizeCollectionConfig({
    ...draftConfig,
    allowlistSegments: nextSegments,
  }, collection);
  let nextPublishedConfig = null;
  let nextSalePhases = clone(collection.salePhases);
  let nextStatus = collection.status;
  let nextTimeLeft = collection.timeLeft;
  let nextPriceTon = collection.priceTon;
  let nextMaxPerWallet = collection.maxPerWallet;

  if (publishedConfig) {
    nextPublishedConfig = normalizeCollectionConfig({
      ...publishedConfig,
      allowlistSegments: nextSegments,
    }, collection);
    validatePublishedPhaseMutations(nextPublishedConfig, publishedConfig);
    const nextSummary = buildPublishedCollectionSummary(collection, nextPublishedConfig);
    nextSalePhases = nextSummary.salePhases;
    nextStatus = nextSummary.status;
    nextTimeLeft = nextSummary.timeLeft;
    nextPriceTon = nextSummary.priceTon;
    nextMaxPerWallet = nextSummary.maxPerWallet;
  }

  await prisma.collection.update({
    where: { id: collection.id },
    data: {
      allowlist: clone(allowlist),
      draftConfig: clone(nextDraftConfig),
      publishedConfig: nextPublishedConfig ? clone(nextPublishedConfig) : null,
      salePhases: clone(nextSalePhases),
      status: nextStatus,
      timeLeft: nextTimeLeft,
      priceTon: nextPriceTon,
      maxPerWallet: nextMaxPerWallet,
      configVersion: collection.configVersion + 1,
    },
  });

  return clone(allowlist);
}

async function assertStickerGenerationJobAccess(sessionRecord, jobRecord, message = "You do not have access to this sticker generation job") {
  assertAuthenticatedSession(sessionRecord, "Authentication is required to access sticker generation jobs");

  if (isAdminSession(sessionRecord)) {
    return;
  }

  if (jobRecord.collectionId) {
    const collection = await findCollection(jobRecord.collectionId);
    assertCollectionAccess(sessionRecord, collection, message);
    return;
  }

  if (sessionRecord.telegramUserId && sessionRecord.telegramUserId === jobRecord.creatorUserId) {
    return;
  }

  throw createHttpError(403, message);
}

async function processStickerGenerationJob(jobId) {
  const jobRecord = await prisma.stickerGenerationJob.findUnique({
    where: { id: String(jobId) },
    include: {
      template: true,
      referenceAsset: true,
    },
  });

  if (!jobRecord) {
    return;
  }

  const provider = jobRecord.useFastModel
    ? createAiVideoProvider({ useFastModel: true })
    : aiVideoProvider;

  const referenceAssetIds = Array.isArray(jobRecord.referenceAssetIdsJson)
    ? jobRecord.referenceAssetIdsJson.map((value) => String(value ?? "").trim()).filter(Boolean)
    : jobRecord.referenceAssetId
      ? [String(jobRecord.referenceAssetId)]
      : [];
  const referenceImageUrls = referenceAssetIds
    .map((assetId) => buildPublicSourceAssetUrl(assetId))
    .filter(Boolean);

  await prisma.stickerGenerationJob.update({
    where: { id: String(jobId) },
    data: {
      status: "running",
      errorsJson: [],
    },
  });

  try {
    let providerGenerationId = jobRecord.providerGenerationId;
    let providerUsed = jobRecord.providerUsed ?? null;

    if (!providerGenerationId) {
      const generation = await provider.createStickerVideo({
        prompt: jobRecord.normalizedPrompt,
        referenceImageUrls,
        durationSeconds: 4,
      });
      providerGenerationId = generation.generationId;
      providerUsed = generation.providerUsed || provider.name || jobRecord.provider;
      await prisma.stickerGenerationJob.update({
        where: { id: String(jobId) },
        data: {
          providerGenerationId,
          providerUsed,
        },
      });
    }

    let completedStatus = null;

    for (let attempt = 0; attempt < 90; attempt += 1) {
      const status = await provider.getGenerationStatus(providerGenerationId);

      if (status.status === "completed") {
        completedStatus = status;
        break;
      }

      if (status.status === "failed") {
        throw createHttpError(502, status.errorMessage || "AI generation failed");
      }

      await wait(1000);
    }

    if (!completedStatus) {
      throw createHttpError(504, "AI generation timed out");
    }

    const downloadedSourcePath = await provider.downloadGeneration(providerGenerationId);
    const sourceBuffer = await fs.promises.readFile(downloadedSourcePath);
    const sourceStorageKey = await storeBufferAsStickerObject("other", path.basename(downloadedSourcePath), sourceBuffer);
    const outputStorageKey = createStorageKey({
      assetId: randomUUID(),
      kind: "other",
      originalName: `${jobRecord.id}.webm`,
    });
    await convertToVideoStickerWebm(resolveStoragePath(sourceStorageKey), resolveStoragePath(outputStorageKey));
    const previewStorageKey = createStorageKey({
      assetId: randomUUID(),
      kind: "preview",
      originalName: `${jobRecord.id}.png`,
    });

    try {
      await generateVideoStickerPreview(resolveStoragePath(outputStorageKey), resolveStoragePath(previewStorageKey));
    } catch {
      // Preview generation should not hide a valid converted sticker.
    }

    const effectiveProviderName = providerUsed || provider.name || jobRecord.provider;
    const chargeCents = getProviderCostCentsPerClip(effectiveProviderName, jobRecord.useFastModel);

    await prisma.stickerGenerationJob.update({
      where: { id: String(jobId) },
      data: {
        status: "completed",
        outputSourcePath: sourceStorageKey,
        outputWebmPath: outputStorageKey,
        previewPath: await getStoredObjectStats(previewStorageKey) ? previewStorageKey : null,
        errorsJson: [],
        costCents: chargeCents,
        providerUsed: effectiveProviderName,
      },
    });

    await recordAiSpend(jobRecord.creatorUserId, effectiveProviderName, jobRecord.id, chargeCents);

    if (jobRecord.templateId) {
      const outputBuffer = await fs.promises.readFile(resolveStoragePath(outputStorageKey));
      const previewBuffer = await getStoredObjectStats(previewStorageKey)
        ? fs.promises.readFile(resolveStoragePath(previewStorageKey))
        : null;
      await createStickerAssetRecord({
        templateId: jobRecord.templateId,
        title: `Generated Sticker ${new Date(jobRecord.createdAt).toISOString().slice(0, 16).replace("T", " ")}`,
        emojiList: [],
        keywords: [],
        fileName: `${jobRecord.id}.webm`,
        fileBuffer: outputBuffer,
        previewBuffer,
        previewFileName: `${jobRecord.id}.png`,
      });

      const refreshedTemplate = await refreshStickerTemplateStatus(jobRecord.templateId);

      if (!refreshedTemplate.heroStickerAssetId && Array.isArray(refreshedTemplate.assets) && refreshedTemplate.assets[0]) {
        await prisma.stickerPackTemplate.update({
          where: { id: String(jobRecord.templateId) },
          data: {
            heroStickerAssetId: refreshedTemplate.assets[0].id,
          },
        });
        await refreshStickerTemplateStatus(jobRecord.templateId);
      }
    }
  } catch (error) {
    await prisma.stickerGenerationJob.update({
      where: { id: String(jobId) },
      data: {
        status: "failed",
        errorsJson: [error instanceof Error ? error.message : "Sticker generation failed"],
      },
    });
  }
}

function pumpStickerGenerationJob(jobId) {
  const normalizedJobId = String(jobId);

  if (stickerGenerationJobsInFlight.has(normalizedJobId)) {
    return;
  }

  stickerGenerationJobsInFlight.add(normalizedJobId);
  void (async () => {
    try {
      await processStickerGenerationJob(normalizedJobId);
    } finally {
      stickerGenerationJobsInFlight.delete(normalizedJobId);
    }
  })();
}

async function processStickerClaimInternal(claimId, expectedTelegramUserId = null) {
  const claimRecord = await prisma.stickerPackClaim.findUnique({
    where: { id: String(claimId) },
    include: {
      collection: true,
      template: {
        include: {
          assets: true,
          heroStickerAsset: true,
          coverAsset: true,
        },
      },
    },
  });

  if (!claimRecord) {
    throw createHttpError(404, "Sticker claim not found");
  }

  if (expectedTelegramUserId && String(claimRecord.telegramUserId) !== String(expectedTelegramUserId)) {
    throw createHttpError(403, "This claim token belongs to another Telegram user");
  }

  if (claimRecord.status === "ready" && claimRecord.telegramAddUrl) {
    return claimRecord;
  }

  await prisma.stickerPackClaim.update({
    where: { id: String(claimId) },
    data: {
      status: "creating",
      errorMessage: null,
    },
  });

  try {
    const stickers = claimRecord.template.assets
      .sort((left, right) => Number(left.order) - Number(right.order))
      .map((asset) => ({
        format: String(asset.format),
        filePath: resolveStoragePath(asset.filePath),
        emojiList: Array.isArray(asset.emojiJson) ? asset.emojiJson.map((value) => String(value ?? "").trim()).filter(Boolean) : [],
        keywords: Array.isArray(asset.keywordsJson) ? asset.keywordsJson.map((value) => String(value ?? "").trim()).filter(Boolean) : [],
      }));

    if (stickers.length === 0 || stickers.some((asset) => asset.emojiList.length === 0)) {
      throw createHttpError(409, "Sticker template is not ready for claim. Make sure all stickers are valid and have emoji assigned.");
    }

    const stickerSet = await createUserOwnedStickerSet({
      telegramUserId: claimRecord.telegramUserId,
      collectionSlug: claimRecord.collection.slug,
      claimId: claimRecord.id,
      title: claimRecord.collection.name,
      stickers,
    });

    return prisma.stickerPackClaim.update({
      where: { id: String(claimId) },
      data: {
        status: "ready",
        telegramStickerSetName: stickerSet.stickerSetName,
        telegramStickerSetTitle: stickerSet.stickerSetTitle,
        telegramAddUrl: stickerSet.addUrl,
        errorMessage: stickerSet.mode === "mock" ? "Mock/dev sticker claim mode" : null,
      },
    });
  } catch (error) {
    await prisma.stickerPackClaim.update({
      where: { id: String(claimId) },
      data: {
        status: "failed",
        errorMessage: error instanceof Error ? error.message : "Sticker claim failed",
      },
    });
    throw error;
  }
}

export async function createStickerTemplate(input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  assertAuthenticatedSession(sessionRecord, "Authenticate before creating a sticker template");

  if (!sessionRecord.telegramUserId) {
    throw createHttpError(403, "Telegram authentication is required to create sticker templates");
  }

  const title = normalizeTextValue(input?.title, "Untitled Sticker Pack");
  const templateRecord = await prisma.stickerPackTemplate.create({
    data: {
      id: randomUUID(),
      creatorUserId: sessionRecord.telegramUserId,
      title,
      description: normalizeTextValue(input?.description, ""),
      format: normalizeStickerTemplateFormat(input?.format),
      status: "draft",
      stickerCount: 0,
    },
    include: {
      assets: true,
      heroStickerAsset: true,
      coverAsset: true,
    },
  });

  return { template: buildStickerTemplate(templateRecord) };
}

export async function getStickerTemplate(templateId, sessionId) {
  const sessionRecord = await getSessionRecord(sessionId);
  const templateRecord = await getStickerTemplateRecord(templateId, {
    includeAssets: true,
    includeCollection: true,
  });
  await assertStickerTemplateAccess(sessionRecord, templateRecord);
  return { template: buildStickerTemplate(templateRecord) };
}

export async function updateStickerTemplate(templateId, input, sessionId) {
  const sessionRecord = await getSessionRecord(sessionId);
  const templateRecord = await getStickerTemplateRecord(templateId, {
    includeAssets: true,
    includeCollection: true,
  });
  await assertStickerTemplateAccess(sessionRecord, templateRecord);
  const assetIds = Array.isArray(templateRecord.assets) ? templateRecord.assets.map((asset) => asset.id) : [];
  const nextHeroStickerAssetId = input?.heroStickerAssetId && assetIds.includes(String(input.heroStickerAssetId))
    ? String(input.heroStickerAssetId)
    : templateRecord.heroStickerAssetId;
  const nextCoverAssetId = input?.coverAssetId && assetIds.includes(String(input.coverAssetId))
    ? String(input.coverAssetId)
    : templateRecord.coverAssetId;
  const updated = await prisma.stickerPackTemplate.update({
    where: { id: String(templateId) },
    data: {
      title: input?.title !== undefined ? normalizeTextValue(input.title, templateRecord.title) : undefined,
      description: input?.description !== undefined ? normalizeTextValue(input.description, templateRecord.description) : undefined,
      format: input?.format ? normalizeStickerTemplateFormat(input.format, templateRecord.format) : undefined,
      heroStickerAssetId: nextHeroStickerAssetId ?? null,
      coverAssetId: nextCoverAssetId ?? null,
    },
    include: {
      assets: true,
      heroStickerAsset: true,
      coverAsset: true,
      collection: true,
    },
  });

  if (updated.collectionId) {
    await syncCollectionStickerPackSummary(updated.collectionId, updated);
  }

  return { template: buildStickerTemplate(updated) };
}

export async function validateStickerSource(input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  assertAuthenticatedSession(sessionRecord, "Authenticate before validating sticker files");
  const sourceAssetId = normalizeOptionalString(input?.sourceAssetId);

  if (!sourceAssetId) {
    throw createHttpError(400, "sourceAssetId is required");
  }

  const sourceAssetRecord = await prisma.sourceAsset.findUnique({
    where: { id: sourceAssetId },
  });

  if (!sourceAssetRecord) {
    throw createHttpError(404, "Upload asset not found");
  }

  if (sourceAssetRecord.collectionId) {
    const collection = await findCollection(sourceAssetRecord.collectionId);
    assertCollectionAccess(sessionRecord, collection, "You do not have access to this upload");
  } else if (sourceAssetRecord.ownerUserId && sourceAssetRecord.ownerUserId !== sessionRecord.telegramUserId && !isAdminSession(sessionRecord)) {
    throw createHttpError(403, "You do not have access to this upload");
  }

  const absolutePath = resolveStoragePath(sourceAssetRecord.storageKey);
  const extension = path.extname(sourceAssetRecord.originalName).toLowerCase();

  if (extension === ".zip") {
    const parsed = await parseStickerZipArchive(absolutePath);
    const items = [];

    for (const sticker of parsed.stickers) {
      const summary = detectStickerAssetFormat(sticker.fileName) === "webm"
        ? null
        : validateTgsLikeBuffer(sticker.fileBuffer, sticker.fileName, { emojiList: sticker.emoji });
      items.push({
        id: sticker.id,
        title: sticker.title,
        emoji: sticker.emoji,
        keywords: sticker.keywords,
        fileName: sticker.fileName,
        previewFileName: sticker.previewFileName,
        format: detectStickerAssetFormat(sticker.fileName),
        ...(summary ? { validation: summary } : {}),
      });
    }

    return {
      title: parsed.title,
      description: parsed.description,
      format: parsed.format,
      heroId: parsed.heroId,
      items,
    };
  }

  if (extension === ".webm") {
    return validateVideoSticker(absolutePath);
  }

  if (extension === ".tgs" || extension === ".json") {
    const buffer = await fs.promises.readFile(absolutePath);
    return validateTgsLikeBuffer(buffer, sourceAssetRecord.originalName, {
      emojiList: Array.isArray(input?.emojiList) ? input.emojiList : [],
    });
  }

  throw createHttpError(415, "Unsupported sticker format");
}

export async function attachStickerTemplateAssets(templateId, input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  const templateRecord = await getStickerTemplateRecord(templateId, {
    includeAssets: true,
    includeCollection: true,
  });
  await assertStickerTemplateAccess(sessionRecord, templateRecord);
  const replaceExisting = input?.replaceExisting === true;

  if (replaceExisting && Array.isArray(templateRecord.assets) && templateRecord.assets.length > 0) {
    await prisma.stickerPackTemplate.update({
      where: { id: String(templateId) },
      data: {
        heroStickerAssetId: null,
        coverAssetId: null,
      },
    });
    await Promise.all(templateRecord.assets.map((asset) => deleteStickerAssetStorage(asset)));
    await prisma.stickerAsset.deleteMany({
      where: { templateId: String(templateId) },
    });
  }

  const normalizedSourceAssetIds = Array.isArray(input?.sourceAssetIds)
    ? input.sourceAssetIds.map((value) => String(value ?? "").trim()).filter(Boolean)
    : normalizeOptionalString(input?.sourceAssetId)
      ? [String(input.sourceAssetId).trim()]
      : [];
  const createdAssets = [];

  for (const sourceAssetId of normalizedSourceAssetIds) {
    const sourceAssetRecord = await prisma.sourceAsset.findUnique({
      where: { id: sourceAssetId },
    });

    if (!sourceAssetRecord) {
      throw createHttpError(404, "Upload asset not found");
    }

    if (sourceAssetRecord.ownerUserId && sourceAssetRecord.ownerUserId !== sessionRecord.telegramUserId && !isAdminSession(sessionRecord)) {
      throw createHttpError(403, "You do not have access to this upload");
    }

    const absolutePath = resolveStoragePath(sourceAssetRecord.storageKey);
    const extension = path.extname(sourceAssetRecord.originalName).toLowerCase();

    if (extension === ".zip") {
      const parsed = await parseStickerZipArchive(absolutePath);

      for (const sticker of parsed.stickers) {
        const assetRecord = await createStickerAssetRecord({
          templateId,
          sourceAssetId: sourceAssetRecord.id,
          title: sticker.title,
          emojiList: sticker.emoji,
          keywords: sticker.keywords,
          fileName: sticker.fileName,
          fileBuffer: sticker.fileBuffer,
          previewBuffer: sticker.previewBuffer,
          previewFileName: sticker.previewFileName,
          order: sticker.order + 1,
        });
        createdAssets.push(assetRecord);
      }

      const heroAsset = createdAssets.find((asset) => path.basename(String(parsed.heroId ?? "")) && asset.title === parsed.heroId)
        ?? createdAssets[0]
        ?? null;
      const refreshedTemplate = await prisma.stickerPackTemplate.update({
        where: { id: String(templateId) },
        data: {
          title: normalizeTextValue(parsed.title, templateRecord.title),
          description: normalizeTextValue(parsed.description, templateRecord.description),
          format: normalizeStickerTemplateFormat(parsed.format, templateRecord.format),
          heroStickerAssetId: heroAsset?.id ?? templateRecord.heroStickerAssetId,
        },
      });

      await refreshStickerTemplateStatus(refreshedTemplate.id);
      return getStickerTemplate(templateId, sessionId);
    }

    const fileBuffer = await fs.promises.readFile(absolutePath);
    const assetRecord = await createStickerAssetRecord({
      templateId,
      sourceAssetId: sourceAssetRecord.id,
      title: input?.title ?? path.basename(sourceAssetRecord.originalName, path.extname(sourceAssetRecord.originalName)),
      emojiList: Array.isArray(input?.emojiList) ? input.emojiList : [],
      keywords: Array.isArray(input?.keywords) ? input.keywords : [],
      fileName: sourceAssetRecord.originalName,
      fileBuffer,
    });
    createdAssets.push(assetRecord);
  }

  const refreshedTemplate = await refreshStickerTemplateStatus(templateId);

  if (!refreshedTemplate.heroStickerAssetId && Array.isArray(refreshedTemplate.assets) && refreshedTemplate.assets[0]) {
    await prisma.stickerPackTemplate.update({
      where: { id: String(templateId) },
      data: {
        heroStickerAssetId: refreshedTemplate.assets[0].id,
      },
    });
    await refreshStickerTemplateStatus(templateId);
  }

  return getStickerTemplate(templateId, sessionId);
}

export async function reorderStickerTemplateAssets(templateId, assetIds, sessionId) {
  const sessionRecord = await getSessionRecord(sessionId);
  const templateRecord = await getStickerTemplateRecord(templateId, {
    includeAssets: true,
    includeCollection: true,
  });
  await assertStickerTemplateAccess(sessionRecord, templateRecord);
  const allowedIds = new Set((templateRecord.assets ?? []).map((asset) => asset.id));
  const normalizedAssetIds = Array.isArray(assetIds) ? assetIds.map((value) => String(value ?? "").trim()).filter((value) => allowedIds.has(value)) : [];

  for (let index = 0; index < normalizedAssetIds.length; index += 1) {
    await prisma.stickerAsset.update({
      where: { id: normalizedAssetIds[index] },
      data: { order: index + 1 },
    });
  }

  return getStickerTemplate(templateId, sessionId);
}

export async function updateStickerAsset(assetId, input, sessionId) {
  const sessionRecord = await getSessionRecord(sessionId);
  const assetRecord = await getStickerAssetRecord(assetId, { includeTemplate: true });
  const templateRecord = await getStickerTemplateRecord(assetRecord.templateId, {
    includeAssets: true,
    includeCollection: true,
  });
  await assertStickerTemplateAccess(sessionRecord, templateRecord);
  const emojiList = Array.isArray(input?.emojiList) ? input.emojiList.map((value) => String(value ?? "").trim()).filter(Boolean) : [];
  const keywords = Array.isArray(input?.keywords) ? input.keywords.map((value) => String(value ?? "").trim()).filter(Boolean) : [];
  const fileBuffer = await fs.promises.readFile(resolveStoragePath(assetRecord.filePath));
  const summary = assetRecord.format === "webm"
    ? await validateVideoSticker(resolveStoragePath(assetRecord.filePath))
    : validateTgsLikeBuffer(fileBuffer, assetRecord.filePath, { emojiList });
  const validationErrors = [
    ...(emojiList.length > 0 ? [] : ["At least one emoji is required for every sticker"]),
    ...(summary?.errors ?? []),
  ];

  await prisma.stickerAsset.update({
    where: { id: String(assetId) },
    data: {
      title: input?.title !== undefined ? normalizeTextValue(input.title, assetRecord.title) : undefined,
      emojiJson: emojiList,
      keywordsJson: keywords,
      validationStatus: validationErrors.length === 0 ? "valid" : "invalid",
      validationErrorsJson: validationErrors,
    },
  });

  await refreshStickerTemplateStatus(templateRecord.id);
  return getStickerTemplate(templateRecord.id, sessionId);
}

export async function publishStickerTemplate(templateId, _input, sessionId) {
  const sessionRecord = await getSessionRecord(sessionId);
  const templateRecord = await getStickerTemplateRecord(templateId, {
    includeAssets: true,
    includeCollection: true,
  });
  await assertStickerTemplateAccess(sessionRecord, templateRecord);
  const hasAssets = Array.isArray(templateRecord.assets) && templateRecord.assets.length > 0;
  const invalidAssets = Array.isArray(templateRecord.assets)
    ? templateRecord.assets.filter((asset) => asset.validationStatus !== "valid").length
    : 0;

  if (!hasAssets) {
    throw createHttpError(409, "Sticker template does not contain any assets");
  }

  if (invalidAssets > 0) {
    throw createHttpError(409, "Sticker template still has invalid assets");
  }

  const nextStatus = templateRecord.collectionId ? "published" : "ready";
  const updated = await prisma.stickerPackTemplate.update({
    where: { id: String(templateId) },
    data: {
      status: nextStatus,
    },
    include: {
      assets: true,
      heroStickerAsset: true,
      coverAsset: true,
      collection: true,
    },
  });

  if (updated.collectionId) {
    await syncCollectionStickerPackSummary(updated.collectionId, updated);
  }

  return { template: buildStickerTemplate(updated) };
}

function normalizeTgsPrompt(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
}

function normalizeTgsPresetValue(value, allowedValues, fallback) {
  const normalized = String(value ?? "").trim();
  return allowedValues.has(normalized) ? normalized : fallback;
}

function buildTgsGenerationTargets(input) {
  const requestedCount = Math.max(1, Math.min(6, Number(input?.count) || 6));

  if (input?.useDefaultPack === true || requestedCount >= 2) {
    return TGS_PACK_PRESETS.slice(0, requestedCount);
  }

  const action = normalizeTgsPresetValue(input?.action, TGS_ACTIONS, "idle");
  const mood = normalizeTgsPresetValue(input?.mood, TGS_MOODS, "happy");

  return [{
    suffix: `01_${action}_${mood}`.replace(/[^a-zA-Z0-9_-]/g, "_").toLowerCase(),
    action,
    mood,
  }];
}

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function normalizeSvgColor(value, fallback) {
  const color = String(value ?? "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : fallback;
}

function buildTgsStickerPreviewSvgBuffer(spec) {
  const character = spec?.character ?? {};
  const action = String(spec?.action ?? "idle");
  const mood = String(character.mood ?? "happy");
  const type = String(character.type ?? "blob");
  const mainColor = normalizeSvgColor(character.mainColor, "#7DD3C0");
  const outlineColor = normalizeSvgColor(character.outlineColor, "#1F2937");
  const accentColor = normalizeSvgColor(character.accentColor, "#FFE3A3");
  const strokeWidth = Math.max(6, Math.min(16, Number(spec?.style?.lineWidth) || 8));
  const moodMouth = mood === "angry"
    ? "M210 322 Q256 286 302 322"
    : mood === "sleepy"
      ? "M226 316 Q256 332 286 316"
      : mood === "sad"
        ? "M220 326 Q256 294 292 326"
        : "M214 306 Q256 346 298 306";
  const eyeShape = mood === "sleepy"
    ? `<path d="M188 244 Q208 236 228 244" fill="none" stroke="${outlineColor}" stroke-width="${strokeWidth}" stroke-linecap="round" /><path d="M284 244 Q304 236 324 244" fill="none" stroke="${outlineColor}" stroke-width="${strokeWidth}" stroke-linecap="round" />`
    : mood === "love"
      ? `<path d="M188 236 C188 222 210 218 220 236 C230 218 252 222 252 236 C252 258 220 272 220 272 C220 272 188 258 188 236 Z" fill="${accentColor}" stroke="${outlineColor}" stroke-width="6" /><path d="M260 236 C260 222 282 218 292 236 C302 218 324 222 324 236 C324 258 292 272 292 272 C292 272 260 258 260 236 Z" fill="${accentColor}" stroke="${outlineColor}" stroke-width="6" />`
      : `<circle cx="210" cy="246" r="13" fill="${outlineColor}" /><circle cx="302" cy="246" r="13" fill="${outlineColor}" /><circle cx="215" cy="241" r="4" fill="#FFFFFF" /><circle cx="307" cy="241" r="4" fill="#FFFFFF" />`;
  const ears = type === "cat"
    ? `<path d="M166 178 L202 96 L240 174 Z" fill="${mainColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" /><path d="M272 174 L310 96 L346 178 Z" fill="${mainColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" />`
    : type === "bear"
      ? `<circle cx="176" cy="178" r="44" fill="${mainColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" /><circle cx="336" cy="178" r="44" fill="${mainColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" />`
      : "";
  const body = type === "ghost"
    ? `<path d="M146 214 C146 134 204 92 256 92 C308 92 366 134 366 214 L366 372 L326 344 L286 372 L246 344 L206 372 L166 344 L146 372 Z" fill="${mainColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" />`
    : `<path d="M138 262 C138 158 192 112 256 112 C320 112 374 158 374 262 C374 354 326 410 256 410 C186 410 138 354 138 262 Z" fill="${mainColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" />`;
  const actionAccent = action === "wave"
    ? `<path d="M364 248 C420 200 438 148 418 116" fill="none" stroke="${outlineColor}" stroke-width="${strokeWidth + 2}" stroke-linecap="round" /><circle cx="422" cy="108" r="22" fill="${accentColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" />`
    : action === "thumbs_up"
      ? `<path d="M356 292 L424 292 L424 350 L356 350 Z" fill="${accentColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" /><path d="M386 292 L408 246 L432 258 L414 300" fill="${accentColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" />`
      : action === "heart_hug"
        ? `<path d="M256 388 C206 352 176 326 176 286 C176 252 218 240 256 278 C294 240 336 252 336 286 C336 326 306 352 256 388 Z" fill="${accentColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" />`
        : action === "angry_puff"
          ? `<circle cx="374" cy="198" r="28" fill="${accentColor}" stroke="${outlineColor}" stroke-width="${strokeWidth}" /><circle cx="414" cy="174" r="15" fill="${accentColor}" stroke="${outlineColor}" stroke-width="6" />`
          : action === "sleepy_hug"
            ? `<path d="M352 138 L390 138 L358 184 L398 184" fill="none" stroke="${accentColor}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />`
            : "";
  const cheeks = mood === "angry"
    ? `<path d="M184 218 L232 236" stroke="${outlineColor}" stroke-width="7" stroke-linecap="round" /><path d="M328 218 L280 236" stroke="${outlineColor}" stroke-width="7" stroke-linecap="round" />`
    : `<circle cx="178" cy="286" r="16" fill="${accentColor}" opacity="0.75" /><circle cx="334" cy="286" r="16" fill="${accentColor}" opacity="0.75" />`;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" role="img" aria-label="${escapeXml(mood)} ${escapeXml(action)} sticker preview">
  <rect width="512" height="512" rx="96" fill="#0F172A"/>
  <circle cx="256" cy="256" r="202" fill="#FFFFFF" opacity="0.08"/>
  ${ears}
  ${body}
  ${eyeShape}
  ${cheeks}
  <path d="${moodMouth}" fill="none" stroke="${outlineColor}" stroke-width="${strokeWidth}" stroke-linecap="round"/>
  ${actionAccent}
</svg>`;

  return Buffer.from(svg, "utf8");
}

export async function generateStickerTemplateTgsAssets(templateId, input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  assertAuthenticatedSession(sessionRecord, "Authenticate with Telegram before generating TGS stickers");

  if (!sessionRecord.telegramUserId) {
    throw createHttpError(403, "Telegram authentication is required to generate TGS stickers");
  }

  let templateRecord = await getStickerTemplateRecord(templateId, {
    includeAssets: true,
    includeCollection: true,
  });
  await assertStickerTemplateAccess(sessionRecord, templateRecord);

  if (templateRecord.format !== "tgs") {
    templateRecord = await prisma.stickerPackTemplate.update({
      where: { id: String(templateRecord.id) },
      data: { format: "tgs" },
      include: {
        assets: true,
        heroStickerAsset: true,
        coverAsset: true,
        collection: true,
      },
    });
  }

  const prompt = normalizeTgsPrompt(input?.prompt);

  if (!prompt) {
    throw createHttpError(400, "prompt is required");
  }

  const targets = buildTgsGenerationTargets(input);
  await assertAndReserveDailyBudget(
    sessionRecord.telegramUserId,
    targets.map(() => ({ costCents: TGS_GENERATION_COST_CENTS })),
  );

  const generatedOutputs = await Promise.all(targets.map(async (target) => {
    const { buffer, spec } = await generateTgsFromPrompt(prompt, {
      action: target.action,
      mood: target.mood,
    });

    return { target, buffer, spec };
  }));
  const createdAssets = [];

  for (const output of generatedOutputs) {
    const assetRecord = await createStickerAssetRecord({
      templateId: templateRecord.id,
      title: `${output.target.suffix.replace(/_/g, " ")} sticker`,
      emojiList: ["\uD83C\uDFA8"],
      keywords: [output.spec.action, output.spec.character?.mood].filter(Boolean),
      fileName: `${output.target.suffix}.tgs`,
      fileBuffer: output.buffer,
      previewBuffer: buildTgsStickerPreviewSvgBuffer(output.spec),
      previewFileName: `${output.target.suffix}.svg`,
    });

    createdAssets.push(assetRecord);
    await recordAiSpend(sessionRecord.telegramUserId, "openai_tgs", null, TGS_GENERATION_COST_CENTS);
  }

  let refreshedTemplate = await refreshStickerTemplateStatus(templateRecord.id);

  if (!refreshedTemplate.heroStickerAssetId && createdAssets[0]) {
    await prisma.stickerPackTemplate.update({
      where: { id: String(templateRecord.id) },
      data: {
        heroStickerAssetId: createdAssets[0].id,
      },
    });
    refreshedTemplate = await refreshStickerTemplateStatus(templateRecord.id);
  }

  return {
    template: buildStickerTemplate(refreshedTemplate),
    assets: createdAssets.map((asset) => buildStickerAsset(asset)).filter(Boolean),
  };
}

function getDailyBudgetCapCents() {
  const value = Number(process.env.AI_DAILY_USER_BUDGET_USD || "10");
  const usd = Number.isFinite(value) && value > 0 ? value : 10;
  return Math.round(usd * 100);
}

function startOfUtcDay(reference = new Date()) {
  const day = new Date(reference);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

export async function getDailyAiSpendCents(userId) {
  const day = startOfUtcDay();
  const aggregate = await prisma.aiUsageLedger.aggregate({
    where: { userId: String(userId), day },
    _sum: { costCents: true },
  });
  return Number(aggregate._sum.costCents || 0);
}

async function assertAndReserveDailyBudget(userId, jobs) {
  if (!jobs.length) {
    return;
  }

  const cap = getDailyBudgetCapCents();
  const estimated = jobs.reduce((sum, entry) => sum + Math.max(0, Number(entry.costCents || 0)), 0);
  const spent = await getDailyAiSpendCents(userId);

  if (spent + estimated > cap) {
    const error = new Error(
      `Daily AI budget exceeded. Cap=$${(cap / 100).toFixed(2)}, already spent=$${(spent / 100).toFixed(2)}, requested=$${(estimated / 100).toFixed(2)}.`,
    );
    error.statusCode = 429;
    error.code = "DAILY_BUDGET_EXCEEDED";
    error.resetAt = new Date(Date.UTC(
      startOfUtcDay().getUTCFullYear(),
      startOfUtcDay().getUTCMonth(),
      startOfUtcDay().getUTCDate() + 1,
    )).toISOString();
    throw error;
  }
}

export async function recordAiSpend(userId, provider, jobId, costCents) {
  if (!userId || !provider) {
    return;
  }

  await prisma.aiUsageLedger.create({
    data: {
      userId: String(userId),
      day: startOfUtcDay(),
      provider,
      jobId: jobId ? String(jobId) : null,
      costCents: Math.max(0, Number(costCents || 0)),
    },
  }).catch(() => {});
}

export async function createStickerGenerationJobs(input, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  assertAuthenticatedSession(sessionRecord, "Authenticate before generating stickers");

  if (!sessionRecord.telegramUserId) {
    throw createHttpError(403, "Telegram authentication is required to generate sticker assets");
  }

  const templateId = normalizeOptionalString(input?.templateId);

  if (!templateId) {
    throw createHttpError(400, "templateId is required");
  }

  const templateRecord = await getStickerTemplateRecord(templateId, {
    includeAssets: true,
    includeCollection: true,
  });
  await assertStickerTemplateAccess(sessionRecord, templateRecord);
  const count = Math.max(1, Math.min(24, Number(input?.count) || 1));
  const useFastModel = Boolean(input?.useFastModel);
  const providerName = getConfiguredAiVideoProviderName();
  const referenceAssetIds = Array.isArray(input?.referenceAssetIds)
    ? input.referenceAssetIds.map((value) => String(value ?? "").trim()).filter(Boolean).slice(0, 3)
    : [];
  const primaryReferenceAssetId = referenceAssetIds[0] || normalizeOptionalString(input?.referenceAssetId) || null;
  const referenceAssetIdsJson = referenceAssetIds.length > 0
    ? referenceAssetIds
    : primaryReferenceAssetId
      ? [primaryReferenceAssetId]
      : [];
  const estimatedCostCents = getProviderCostCentsPerClip(providerName, useFastModel);

  await assertAndReserveDailyBudget(
    sessionRecord.telegramUserId,
    Array.from({ length: count }, () => ({ costCents: estimatedCostCents })),
  );

  const jobs = [];

  for (let index = 0; index < count; index += 1) {
    const normalizedPrompt = buildNormalizedStickerPrompt({
      character: input?.character ?? input?.prompt,
      subject: input?.prompt,
      emotion: input?.emotion,
      action: input?.action,
      style: input?.style,
      backgroundMode: input?.backgroundMode,
      negativePrompt: input?.negativePrompt,
    });
    const jobRecord = await prisma.stickerGenerationJob.create({
      data: {
        id: randomUUID(),
        collectionId: templateRecord.collectionId ?? null,
        templateId: templateRecord.id,
        creatorUserId: sessionRecord.telegramUserId,
        provider: providerName,
        useFastModel,
        prompt: String(input?.prompt ?? "").trim(),
        normalizedPrompt,
        referenceAssetId: primaryReferenceAssetId,
        referenceAssetIdsJson,
        status: "pending",
        errorsJson: [],
      },
    });

    jobs.push(jobRecord);
    pumpStickerGenerationJob(jobRecord.id);
  }

  return {
    jobs: jobs.map((job) => buildStickerGenerationJob(job)).filter(Boolean),
  };
}

export async function getStickerGenerationJob(jobId, sessionId) {
  const sessionRecord = await getSessionRecord(sessionId);
  const jobRecord = await prisma.stickerGenerationJob.findUnique({
    where: { id: String(jobId) },
  });

  if (!jobRecord) {
    throw createHttpError(404, "Sticker generation job not found");
  }

  await assertStickerGenerationJobAccess(sessionRecord, jobRecord);
  return { job: buildStickerGenerationJob(jobRecord) };
}

export async function getStickerGenerationJobBinary(jobId, variant, sessionId) {
  const sessionRecord = await getSessionRecord(sessionId);
  const jobRecord = await prisma.stickerGenerationJob.findUnique({
    where: { id: String(jobId) },
  });

  if (!jobRecord) {
    throw createHttpError(404, "Sticker generation job not found");
  }

  await assertStickerGenerationJobAccess(sessionRecord, jobRecord);
  const storageKey = variant === "preview" ? jobRecord.previewPath : jobRecord.outputWebmPath;

  if (!storageKey) {
    throw createHttpError(404, "Generated sticker file is not ready yet");
  }

  return {
    storagePath: resolveStoragePath(storageKey),
    contentType: variant === "preview" ? getStickerPreviewContentType(storageKey) : "video/webm",
    cacheControl: "private, max-age=60",
  };
}

export async function getStickerAssetBinary(assetId, variant, sessionId = null) {
  const assetRecord = await prisma.stickerAsset.findUnique({
    where: { id: String(assetId) },
    include: {
      template: {
        include: {
          collection: true,
        },
      },
    },
  });

  if (!assetRecord) {
    throw createHttpError(404, "Sticker asset not found");
  }

  const storageKey = variant === "preview"
    ? assetRecord.previewPath
    : variant === "lottie"
      ? assetRecord.lottieSourcePath
      : assetRecord.filePath;

  if (!storageKey) {
    throw createHttpError(404, "Sticker asset variant is unavailable");
  }

  const publishedCollection = assetRecord.template?.collection
    ? buildPersistedCollection(assetRecord.template.collection)
    : null;

  if (!publishedCollection || !publishedCollection.publishedAt) {
    if (!sessionId) {
      throw createHttpError(403, "Sticker asset is not public yet");
    }

    const sessionRecord = await getSessionRecord(sessionId);
    await assertStickerTemplateAccess(sessionRecord, assetRecord.template, "You do not have access to this sticker asset");
  }

  return {
    storagePath: resolveStoragePath(storageKey),
    contentType: variant === "preview"
      ? getStickerPreviewContentType(storageKey)
      : variant === "lottie"
        ? "application/json; charset=utf-8"
        : assetRecord.format === "tgs"
          ? "application/gzip"
          : "video/webm",
    cacheControl: publishedCollection ? "public, max-age=3600" : "private, max-age=60",
  };
}

export async function claimStickerPack(collectionId, sessionId) {
  await ensureStoreInitialized();
  const sessionRecord = await getSessionRecord(sessionId);
  assertAuthenticatedSession(sessionRecord, "Authentication is required to claim a Telegram sticker pack");

  if (!sessionRecord.telegramUserId) {
    throw createHttpError(403, "Telegram authentication is required before claiming a sticker pack");
  }

  if (!sessionRecord.connected) {
    throw createHttpError(401, "Connect a TON wallet before claiming a sticker pack");
  }

  if (!sessionRecord.isWalletVerified) {
    throw createHttpError(403, "Verify your wallet with ton-proof before claiming a sticker pack");
  }

  const collection = await findCollection(collectionId);

  if (collection.kind !== "sticker_pack") {
    throw createHttpError(409, "This collection does not support Telegram sticker pack claims");
  }

  const templateRecord = await getStickerTemplateRecordByCollectionId(collection.id, {
    includeAssets: true,
  });

  if (!templateRecord) {
    throw createHttpError(409, "Sticker pack template is not linked to this collection");
  }

  const walletAddress = String(sessionRecord.walletAddressRaw ?? sessionRecord.walletAddress ?? "").trim();

  if (!walletAddress) {
    throw createHttpError(401, "Connect a TON wallet before claiming a sticker pack");
  }

  const executionService = createBlockchainExecutionService({
    executionMode: collection.executionMode,
    prisma,
  });
  const ownsCollectible = await executionService.verifyOwnership(collection.id, null, walletAddress);

  if (!ownsCollectible) {
    throw createHttpError(403, "Connected wallet does not own a minted item from this collection");
  }

  const claimToken = randomUUID().replace(/-/g, "");
  const uniqueClaimKey = {
    collectionId_templateId_telegramUserId_walletAddress: {
      collectionId: String(collection.id),
      templateId: String(templateRecord.id),
      telegramUserId: String(sessionRecord.telegramUserId),
      walletAddress,
    },
  };
  let claimRecord = await prisma.stickerPackClaim.findUnique({ where: uniqueClaimKey });

  if (!claimRecord) {
    try {
      claimRecord = await prisma.stickerPackClaim.create({
        data: {
          id: randomUUID(),
          collectionId: String(collection.id),
          userId: String(sessionRecord.telegramUserId),
          telegramUserId: String(sessionRecord.telegramUserId),
          walletAddress,
          templateId: String(templateRecord.id),
          status: "pending",
          claimTokenHash: hashUploadToken(claimToken),
        },
      });
    } catch (error) {
      // Lost a race to another concurrent claim — re-read the winning row.
      if (error?.code === "P2002") {
        claimRecord = await prisma.stickerPackClaim.findUnique({ where: uniqueClaimKey });
      }

      if (!claimRecord) {
        throw error;
      }
    }
  } else if (claimRecord.status === "ready") {
    claimRecord = await prisma.stickerPackClaim.update({
      where: { id: String(claimRecord.id) },
      data: {
        claimTokenHash: hashUploadToken(claimToken),
      },
    });
  } else if (claimRecord.status === "failed") {
    claimRecord = await prisma.stickerPackClaim.update({
      where: { id: String(claimRecord.id) },
      data: {
        status: "pending",
        errorMessage: null,
        attempts: 0,
        lockedAt: null,
        claimTokenHash: hashUploadToken(claimToken),
      },
    });
  } else {
    claimRecord = await prisma.stickerPackClaim.update({
      where: { id: String(claimRecord.id) },
      data: {
        claimTokenHash: hashUploadToken(claimToken),
      },
    });
  }

  // The claim is now enqueued; the sticker-claim worker will pick it up and
  // transition pending → creating → ready|failed. HTTP returns immediately.
  if (claimRecord.status === "pending") {
    pumpStickerClaimJob(claimRecord.id);
  }

  return {
    claim: buildStickerPackClaim(claimRecord),
    botStartUrl: await buildClaimBotStartUrl(claimToken),
    mode: getTelegramStickerClaimMode(),
  };
}

export async function getStickerClaim(claimId, sessionId) {
  const sessionRecord = await getSessionRecord(sessionId);
  const claimRecord = await getStickerClaimRecord(claimId, {
    includeCollection: true,
    includeTemplate: true,
  });
  await assertStickerClaimAccess(sessionRecord, claimRecord);
  return {
    claim: buildStickerPackClaim(claimRecord),
    mode: getTelegramStickerClaimMode(),
  };
}

export async function claimStickerPackByStartToken(claimToken, telegramUserId) {
  await ensureStoreInitialized();
  const claimTokenHash = hashUploadToken(claimToken);
  let claimRecord = await prisma.stickerPackClaim.findFirst({
    where: { claimTokenHash },
  });

  if (!claimRecord) {
    throw createHttpError(404, "Claim token is invalid or expired");
  }

  if (String(claimRecord.telegramUserId) !== String(telegramUserId)) {
    throw createHttpError(403, "This claim token belongs to another Telegram user");
  }

  if (claimRecord.status === "pending") {
    pumpStickerClaimJob(claimRecord.id);
  }

  // Give the worker a short synchronous window so the bot can reply with a
  // final link when possible; otherwise the user is told to check back.
  const deadline = Date.now() + 12_000;

  while (
    claimRecord.status !== "ready"
    && claimRecord.status !== "failed"
    && Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    claimRecord = await prisma.stickerPackClaim.findUnique({ where: { id: claimRecord.id } });

    if (!claimRecord) {
      throw createHttpError(404, "Claim disappeared during processing");
    }
  }

  return buildStickerPackClaim(claimRecord);
}

export async function listStickerPacks() {
  const collections = (await listPersistedCollections()).filter((collection) => collection.kind === "sticker_pack");
  return collections.map((collection) => buildCollectionCard(collection));
}
