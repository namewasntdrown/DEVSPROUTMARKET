export interface SessionState {
  id: string;
  connected: boolean;
  walletName: string | null;
  walletAddress: string | null;
  walletAddressRaw: string | null;
  walletAppName: string | null;
  walletChain: string | null;
  isWalletVerified: boolean;
  walletVerifiedAt: string | null;
  role: "guest" | "user" | "admin";
  authMethod: "guest" | "telegram" | "wallet";
  isTelegramAuthenticated: boolean;
  telegramUser: TelegramMiniAppUser | null;
  user: {
    id: string;
    telegramId: number;
    role: "guest" | "user" | "admin";
    displayName: string;
    telegramUser: TelegramMiniAppUser | null;
    createdAt: string;
    updatedAt: string;
    lastSeenAt: string;
  } | null;
}

export interface TelegramMiniAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
}

export interface TelegramBotStatus {
  configured: boolean;
  hasToken: boolean;
  miniAppUrl: string | null;
  mainMiniAppLink?: string | null;
  menuButtonText: string | null;
  webhookUrl: string | null;
  bot: {
    id: number;
    username: string | null;
    firstName: string;
    canJoinGroups: boolean;
    supportsInlineQueries: boolean;
  } | null;
  error: string | null;
}

export interface TelegramValidatedInitData {
  authDate: number;
  queryId: string | null;
  chatType: string | null;
  chatInstance: string | null;
  startParam: string | null;
  user: TelegramMiniAppUser | null;
  receiver: TelegramMiniAppUser | null;
  chat: unknown;
}

export interface CollectionCard {
  id: string;
  slug: string;
  kind: "nft" | "sticker_pack" | "sbt";
  executionMode: "simulation" | "on_chain";
  name: string;
  creator: string;
  verified: boolean;
  price: string;
  priceTon: number;
  minted: number;
  total: number;
  status: string;
  img: string;
  timeLeft: string;
  activePhase: string | null;
  stickerCount: number;
  stickerFormat: string | null;
  isExperimental: boolean;
}

export interface HomeStat {
  label: string;
  value: string;
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface CompatibilityItem {
  label: string;
  sub: string;
}

export interface HomeResponse {
  stats: HomeStat[];
  liveCollections: CollectionCard[];
  endingSoonCollections: CollectionCard[];
  upcomingCollections: CollectionCard[];
  closedCollections: CollectionCard[];
  soldOutCollections: CollectionCard[];
  faqs: FaqItem[];
  compatibility: CompatibilityItem[];
}

export interface SalePhase {
  id: string;
  name: string;
  status: string;
  access: "public" | "allowlist";
  allowlistSegmentIds: string[];
  price: string;
  priceTon: number;
  minted: number;
  walletLimit: number | null;
  supplyCap: number | null;
  startsAt: string | null;
  endsAt: string | null;
}

export interface TraitVariant {
  id: string;
  name: string;
  value: string;
  weight: number;
  imageUrl: string | null;
}

export interface TraitGroup {
  id: string;
  name: string;
  required: boolean;
  variants: TraitVariant[];
}

export interface AllowlistEntry {
  address: string;
  limit: number;
}

export interface AllowlistSegment {
  id: string;
  name: string;
  entries: AllowlistEntry[];
}

export interface CollectionConfig {
  mode: "generate" | "upload";
  name: string;
  symbol: string;
  description: string;
  priceTon: number;
  totalSupply: number;
  royaltyPercent: number;
  maxPerWallet: number;
  websiteUrl: string | null;
  telegramUrl: string | null;
  options: {
    blindMint: boolean;
    revealLater: boolean;
    galleryMint: boolean;
  };
  traits: TraitGroup[];
  allowlistSegments: AllowlistSegment[];
  salePhases: SalePhase[];
  updatedAt: string | null;
}

export type SourceAssetKind = "source_archive" | "image" | "metadata" | "preview" | "other";
export type SourceAssetStatus = "pending" | "uploading" | "uploaded" | "ready" | "failed" | "deleted";

export interface SourceAsset {
  id: string;
  collectionId: string | null;
  ownerUserId: string | null;
  ownerWalletAddress: string | null;
  kind: SourceAssetKind;
  provider: "local" | "s3";
  originalName: string;
  storageKey: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string | null;
  metadata: Record<string, unknown>;
  status: SourceAssetStatus;
  uploadedAt: string | null;
  completedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CreateUploadPresignInput {
  collectionId?: string | null;
  kind: SourceAssetKind;
  fileName: string;
  contentType: string;
  sizeBytes?: number;
  metadata?: Record<string, unknown>;
}

export interface UploadTarget {
  method: "PUT";
  url: string;
  expiresAt: string;
  headers: Record<string, string>;
  maxBytes: number;
}

export interface CreateUploadPresignResponse {
  asset: SourceAsset;
  upload: UploadTarget;
}

export interface ImportJob {
  id: string;
  collectionId: string | null;
  ownerUserId: string | null;
  ownerWalletAddress: string | null;
  mode: "upload" | "generate";
  status: "pending" | "running" | "completed" | "failed" | "canceled";
  progress: number;
  inputAssetId: string | null;
  resultSummary: Record<string, unknown>;
  error: string | null;
  createdAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string | null;
}

export interface PublishJob {
  id: string;
  collectionId: string;
  ownerUserId: string | null;
  ownerWalletAddress: string | null;
  status: "pending" | "running" | "completed" | "failed" | "canceled";
  progress: number;
  expectedVersion: number;
  resultSummary: Record<string, unknown>;
  error: string | null;
  createdAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string | null;
}

export interface NftItemDraft {
  id: string;
  collectionId: string | null;
  importJobId: string | null;
  tokenIndex: number;
  baseName: string;
  itemName: string;
  sourceImagePath: string;
  sourceMetadataPath: string;
  imageUrl: string | null;
  attributes: Array<{ trait_type: string; value: unknown }>;
  metadata: Record<string, unknown>;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ActivityItem {
  wallet: string;
  time: string;
  id: string;
}

export interface CollectionDetail {
  id: string;
  slug: string;
  kind: "nft" | "sticker_pack" | "sbt";
  executionMode: "simulation" | "on_chain";
  name: string;
  symbol: string;
  creator: string;
  verified: boolean;
  status: string;
  description: string;
  bannerImage: string;
  price: string;
  priceTon: number;
  minted: number;
  total: number;
  timeLeft: string;
  maxPerWallet: number;
  contractAddress: string;
  tonNftContract: TonNftContract | null;
  onChainFulfillment: OnChainFulfillmentSummary;
  avatarText: string;
  websiteUrl: string;
  telegramUrl: string;
  previewImages: string[];
  previewItems: NftItemDraft[];
  salePhases: SalePhase[];
  recentMints: ActivityItem[];
  walletMintedCount: number;
  remainingPerWallet: number;
  stickerCount: number;
  stickerFormat: string | null;
  isExperimental: boolean;
  stickerTemplate: StickerTemplate | null;
  latestStickerClaim: StickerClaim | null;
  stickerClaimMode: "mock" | "live";
}

export interface TonNftContract {
  status: "not_prepared" | "prepared" | "submitted" | "deployed" | "simulation" | string;
  address: string | null;
  ownerAddress?: string | null;
  network: "mainnet" | "testnet" | string;
  collectionContentUrl?: string | null;
  commonContentUrl?: string | null;
  lastOrderId?: string | null;
  submittedAt?: string | null;
  deployedAt?: string | null;
  verification?: Record<string, unknown> | null;
}

export interface OnChainFulfillmentItem {
  id: string;
  collectionId: string;
  paymentOrderId?: string | null;
  walletAddress: string;
  walletLabel?: string | null;
  tokenId: string;
  itemIndex: number;
  itemContentPath: string;
  amountTon?: number;
  status: "pending" | "prepared" | "submitted" | "fulfilled" | string;
  createdAt: string | null;
  preparedAt?: string | null;
  submittedAt?: string | null;
  ownerWalletAddress?: string | null;
  itemAddress?: string | null;
  checkedAt?: string | null;
  fulfilledAt?: string | null;
  verification?: Record<string, unknown> | null;
}

export interface OnChainFulfillmentSummary {
  pending: number;
  submitted: number;
  fulfilled: number;
  total: number;
  items: OnChainFulfillmentItem[];
}

export interface MintReceipt {
  mintedCount: number;
  totalTon: number;
  tokenIds: string[];
  walletAddress: string | null;
  remainingSupply: number;
  remainingPerWallet: number;
}

export interface MintTransactionOrder {
  id: string;
  collectionId: string;
  phaseId: string;
  walletAddress: string;
  quantity: number;
  amountTon: number;
  amountNano: string;
  treasuryAddress: string;
  comment: string;
  network: "mainnet" | "testnet" | string;
  status: "prepared" | "confirmed" | string;
  createdAt: string;
  expiresAt: string;
}

export interface TonConnectTransactionRequest {
  validUntil: number;
  messages: Array<{
    address: string;
    amount: string;
    payload?: string;
    stateInit?: string;
  }>;
}

export interface MintTransactionResponse {
  order: MintTransactionOrder;
  transaction: TonConnectTransactionRequest;
}

export interface NftContractDeployOrder {
  id: string;
  collectionId: string;
  walletAddress: string;
  ownerAddress: string;
  address: string;
  amountNano: string;
  network: "mainnet" | "testnet" | string;
  status: "prepared" | "submitted" | "deployed" | string;
  stateInitHash: string;
  codeHash: string;
  createdAt: string;
  expiresAt: string;
}

export interface NftContractDeployResponse {
  order: NftContractDeployOrder;
  contract: TonNftContract;
  transaction: TonConnectTransactionRequest;
}

export interface DashboardStat {
  label: string;
  value: string;
  color: string;
}

export interface DashboardCollection extends CollectionCard {
  revenue: string;
}

export interface DashboardResponse {
  stats: DashboardStat[];
  collections: DashboardCollection[];
}

export interface ManageCollection {
  id: string;
  kind: "nft" | "sticker_pack" | "sbt";
  executionMode: "simulation" | "on_chain";
  name: string;
  symbol: string;
  slug: string;
  status: string;
  minted: number;
  total: number;
  revenue: string;
  holders: string;
  activePhase: string;
  avatarText: string;
  recentActivity: string[];
  configVersion: number;
  publishedAt: string | null;
  hasDraftChanges: boolean;
  activePublishJob: PublishJob | null;
  contractAddress: string;
  tonNftContract: TonNftContract | null;
  onChainFulfillment: OnChainFulfillmentSummary;
  draftConfig: CollectionConfig;
  publishedConfig: CollectionConfig | null;
  previewItems: NftItemDraft[];
  salePhases: SalePhase[];
  allowlist: AllowlistEntry[];
  analytics: {
    summary: Array<{ label: string; value: string }>;
    velocity: number[];
    funnel: Array<{ label: string; value: string; percent: number }>;
  };
  links: {
    mintPage: string;
    shortLink: string;
    embedCode: string;
  };
  payouts: {
    available: string;
    total: string;
    splits: Array<{ address: string; share: number }>;
  };
  stickerCount: number;
  stickerFormat: string | null;
  isExperimental: boolean;
  stickerTemplate: StickerTemplate | null;
  stickerClaims: StickerClaim[];
  stickerClaimMode: "mock" | "live";
}

export interface CreateCollectionInput {
  mode: "generate" | "upload";
  kind?: "nft" | "sticker_pack" | "sbt";
  executionMode?: "simulation" | "on_chain";
  name: string;
  symbol?: string;
  description: string;
  priceTon: number;
  totalSupply: number;
  royaltyPercent: number;
  maxPerWallet: number;
  websiteUrl?: string | null;
  telegramUrl?: string | null;
  traits: TraitGroup[];
  allowlistSegments: AllowlistSegment[];
  salePhases: SalePhase[];
  sourceImportJobId?: string | null;
  stickerTemplateId?: string | null;
  publishOnCreate?: boolean;
  options?: {
    blindMint: boolean;
    revealLater: boolean;
    galleryMint: boolean;
  };
}

export interface StickerAsset {
  id: string;
  title: string | null;
  order: number;
  format: "webm" | "tgs" | "mixed" | string;
  fileUrl: string;
  previewUrl: string | null;
  lottieUrl: string | null;
  emojiList: string[];
  keywords: string[];
  validationStatus: "pending" | "valid" | "invalid" | string;
  validationErrors: string[];
  sizeBytes: number;
  width: number | null;
  height: number | null;
  duration: number | null;
  fps: number | null;
  codec: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface StickerTemplate {
  id: string;
  collectionId: string | null;
  title: string;
  description: string;
  format: "webm" | "tgs" | "mixed" | string;
  status: "draft" | "validating" | "ready" | "published" | "failed" | string;
  stickerCount: number;
  telegramSharedSetName: string | null;
  heroStickerAssetId: string | null;
  coverAssetId: string | null;
  heroPreviewUrl: string | null;
  coverPreviewUrl: string | null;
  assets: StickerAsset[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface StickerGenerationJob {
  id: string;
  collectionId: string | null;
  templateId: string | null;
  creatorUserId: string;
  provider: "luma" | "openai_sora" | "replicate" | "google_veo" | "google_veo_fast" | "openai_tgs" | "mock" | string;
  prompt: string;
  normalizedPrompt: string;
  status: "pending" | "running" | "completed" | "failed" | "canceled" | string;
  providerGenerationId: string | null;
  outputSourcePath: string | null;
  outputWebmUrl: string | null;
  previewUrl: string | null;
  errors: string[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface StickerClaim {
  id: string;
  collectionId: string;
  templateId: string;
  status: "pending" | "creating" | "ready" | "failed" | string;
  telegramStickerSetName: string | null;
  telegramStickerSetTitle: string | null;
  telegramAddUrl: string | null;
  errorMessage: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface WalletSessionPayload {
  walletName: string;
  walletAddress: string;
  walletAddressRaw?: string | null;
  walletAppName?: string | null;
  walletChain?: string | null;
  walletPublicKey?: string | null;
}

export interface TonProofChallenge {
  payload: string;
  expiresAt: string;
}

export interface TonProofProof {
  timestamp: number;
  domain: {
    lengthBytes: number;
    value: string;
  };
  payload: string;
  signature: string;
}

export interface TonProofVerificationInput {
  wallet: WalletSessionPayload & {
    walletStateInit: string;
  };
  proof: TonProofProof;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api";
const collectionRequestCache = new Map<string, Promise<{ collection: CollectionDetail }>>();

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

function normalizeCollectionCard(payload: Partial<CollectionCard> | null | undefined): CollectionCard | null {
  const id = String(payload?.id ?? "").trim();
  const slug = String(payload?.slug ?? "").trim();
  const name = String(payload?.name ?? "").trim() || "Untitled Collection";

  if (!id) {
    return null;
  }

  return {
    id,
    slug: slug || id,
    kind: payload?.kind === "sticker_pack" ? "sticker_pack" : payload?.kind === "sbt" ? "sbt" : "nft",
    executionMode: payload?.executionMode === "on_chain" ? "on_chain" : "simulation",
    name,
    creator: String(payload?.creator ?? "").trim() || "Unknown Creator",
    verified: Boolean(payload?.verified),
    price: String(payload?.price ?? "").trim() || "0 TON",
    priceTon: Number(payload?.priceTon) || 0,
    minted: Math.max(0, Number(payload?.minted) || 0),
    total: Math.max(0, Number(payload?.total) || 0),
    status: String(payload?.status ?? "").trim() || "Unknown",
    img: String(payload?.img ?? "").trim(),
    timeLeft: String(payload?.timeLeft ?? "").trim() || "TBA",
    activePhase: payload?.activePhase ? String(payload.activePhase).trim() || null : null,
    stickerCount: Math.max(0, Number(payload?.stickerCount) || 0),
    stickerFormat: String(payload?.stickerFormat ?? "").trim() || null,
    isExperimental: Boolean(payload?.isExperimental),
  };
}

function normalizeCollectionCards(value: unknown): CollectionCard[] {
  return asArray<Partial<CollectionCard>>(value)
    .map((item) => normalizeCollectionCard(item))
    .filter((item): item is CollectionCard => Boolean(item));
}

function normalizeAllowlistEntry(value: Partial<AllowlistEntry> | null | undefined): AllowlistEntry | null {
  const address = String(value?.address ?? "").trim();

  if (!address) {
    return null;
  }

  return {
    address,
    limit: Math.max(1, Number(value?.limit) || 1),
  };
}

function normalizeAllowlistSegment(value: Partial<AllowlistSegment> | null | undefined, index: number): AllowlistSegment | null {
  const id = String(value?.id ?? "").trim() || `segment-${index + 1}`;
  const name = String(value?.name ?? "").trim() || `Segment ${index + 1}`;

  return {
    id,
    name,
    entries: asArray<Partial<AllowlistEntry>>(value?.entries)
      .map((entry) => normalizeAllowlistEntry(entry))
      .filter((entry): entry is AllowlistEntry => Boolean(entry)),
  };
}

function normalizeTraitVariant(value: Partial<TraitVariant> | null | undefined, index: number): TraitVariant | null {
  const name = String(value?.name ?? "").trim();

  if (!name) {
    return null;
  }

  return {
    id: String(value?.id ?? "").trim() || `variant-${index + 1}`,
    name,
    value: String(value?.value ?? "").trim() || name,
    weight: Math.max(0, Number(value?.weight) || 0),
    imageUrl: String(value?.imageUrl ?? "").trim() || null,
  };
}

function normalizeTraitGroup(value: Partial<TraitGroup> | null | undefined, index: number): TraitGroup | null {
  const name = String(value?.name ?? "").trim();

  if (!name) {
    return null;
  }

  return {
    id: String(value?.id ?? "").trim() || `trait-group-${index + 1}`,
    name,
    required: Boolean(value?.required),
    variants: asArray<Partial<TraitVariant>>(value?.variants)
      .map((variant, variantIndex) => normalizeTraitVariant(variant, variantIndex))
      .filter((variant): variant is TraitVariant => Boolean(variant)),
  };
}

function normalizeSalePhase(value: Partial<SalePhase> | null | undefined, index: number): SalePhase | null {
  const id = String(value?.id ?? "").trim() || `phase-${index + 1}`;
  const name = String(value?.name ?? "").trim() || `Phase ${index + 1}`;

  return {
    id,
    name,
    status: String(value?.status ?? "").trim() || "Draft",
    price: String(value?.price ?? "").trim() || "0 TON",
    access: value?.access === "allowlist" ? "allowlist" : "public",
    allowlistSegmentIds: asArray<string>(value?.allowlistSegmentIds).map((segmentId) => String(segmentId ?? "").trim()).filter(Boolean),
    priceTon: Math.max(0, Number(value?.priceTon) || 0),
    minted: Math.max(0, Number(value?.minted) || 0),
    walletLimit: value?.walletLimit === null || value?.walletLimit === undefined || value?.walletLimit === ""
      ? null
      : Math.max(1, Number(value.walletLimit) || 1),
    supplyCap: value?.supplyCap === null || value?.supplyCap === undefined || value?.supplyCap === ""
      ? null
      : Math.max(1, Number(value.supplyCap) || 1),
    startsAt: String(value?.startsAt ?? "").trim() || null,
    endsAt: String(value?.endsAt ?? "").trim() || null,
  };
}

function normalizeActivityItem(value: Partial<ActivityItem> | null | undefined, index: number): ActivityItem | null {
  const wallet = String(value?.wallet ?? "").trim();
  const id = String(value?.id ?? "").trim();

  if (!wallet && !id) {
    return null;
  }

  return {
    wallet: wallet || `Wallet ${index + 1}`,
    time: String(value?.time ?? "").trim() || "now",
    id: id || `#${index + 1}`,
  };
}

function normalizeStickerAsset(payload: Partial<StickerAsset> | null | undefined): StickerAsset | null {
  const id = String(payload?.id ?? "").trim();

  if (!id) {
    return null;
  }

  return {
    id,
    title: String(payload?.title ?? "").trim() || null,
    order: Math.max(0, Number(payload?.order) || 0),
    format: String(payload?.format ?? "webm"),
    fileUrl: String(payload?.fileUrl ?? "").trim(),
    previewUrl: String(payload?.previewUrl ?? "").trim() || null,
    lottieUrl: String(payload?.lottieUrl ?? "").trim() || null,
    emojiList: asArray<string>(payload?.emojiList).map((value) => String(value ?? "").trim()).filter(Boolean),
    keywords: asArray<string>(payload?.keywords).map((value) => String(value ?? "").trim()).filter(Boolean),
    validationStatus: String(payload?.validationStatus ?? "pending"),
    validationErrors: asArray<string>(payload?.validationErrors).map((value) => String(value ?? "").trim()).filter(Boolean),
    sizeBytes: Math.max(0, Number(payload?.sizeBytes) || 0),
    width: payload?.width === null || payload?.width === undefined ? null : Math.max(0, Number(payload.width) || 0),
    height: payload?.height === null || payload?.height === undefined ? null : Math.max(0, Number(payload.height) || 0),
    duration: payload?.duration === null || payload?.duration === undefined ? null : Math.max(0, Number(payload.duration) || 0),
    fps: payload?.fps === null || payload?.fps === undefined ? null : Math.max(0, Number(payload.fps) || 0),
    codec: String(payload?.codec ?? "").trim() || null,
    createdAt: String(payload?.createdAt ?? "").trim() || null,
    updatedAt: String(payload?.updatedAt ?? "").trim() || null,
  };
}

function normalizeStickerTemplate(payload: Partial<StickerTemplate> | null | undefined): StickerTemplate | null {
  const id = String(payload?.id ?? "").trim();

  if (!id) {
    return null;
  }

  return {
    id,
    collectionId: String(payload?.collectionId ?? "").trim() || null,
    title: String(payload?.title ?? "").trim() || "Untitled Sticker Pack",
    description: String(payload?.description ?? "").trim(),
    format: String(payload?.format ?? "webm"),
    status: String(payload?.status ?? "draft"),
    stickerCount: Math.max(0, Number(payload?.stickerCount) || 0),
    telegramSharedSetName: String(payload?.telegramSharedSetName ?? "").trim() || null,
    heroStickerAssetId: String(payload?.heroStickerAssetId ?? "").trim() || null,
    coverAssetId: String(payload?.coverAssetId ?? "").trim() || null,
    heroPreviewUrl: String(payload?.heroPreviewUrl ?? "").trim() || null,
    coverPreviewUrl: String(payload?.coverPreviewUrl ?? "").trim() || null,
    assets: asArray<Partial<StickerAsset>>(payload?.assets)
      .map((asset) => normalizeStickerAsset(asset))
      .filter((asset): asset is StickerAsset => Boolean(asset))
      .sort((left, right) => left.order - right.order),
    createdAt: String(payload?.createdAt ?? "").trim() || null,
    updatedAt: String(payload?.updatedAt ?? "").trim() || null,
  };
}

function normalizeStickerGenerationJob(payload: Partial<StickerGenerationJob> | null | undefined): StickerGenerationJob | null {
  const id = String(payload?.id ?? "").trim();

  if (!id) {
    return null;
  }

  return {
    id,
    collectionId: String(payload?.collectionId ?? "").trim() || null,
    templateId: String(payload?.templateId ?? "").trim() || null,
    creatorUserId: String(payload?.creatorUserId ?? "").trim(),
    provider: String(payload?.provider ?? "mock"),
    prompt: String(payload?.prompt ?? "").trim(),
    normalizedPrompt: String(payload?.normalizedPrompt ?? "").trim(),
    status: String(payload?.status ?? "pending"),
    providerGenerationId: String(payload?.providerGenerationId ?? "").trim() || null,
    outputSourcePath: String(payload?.outputSourcePath ?? "").trim() || null,
    outputWebmUrl: String(payload?.outputWebmUrl ?? "").trim() || null,
    previewUrl: String(payload?.previewUrl ?? "").trim() || null,
    errors: asArray<string>(payload?.errors).map((value) => String(value ?? "").trim()).filter(Boolean),
    createdAt: String(payload?.createdAt ?? "").trim() || null,
    updatedAt: String(payload?.updatedAt ?? "").trim() || null,
  };
}

function normalizeStickerClaim(payload: Partial<StickerClaim> | null | undefined): StickerClaim | null {
  const id = String(payload?.id ?? "").trim();

  if (!id) {
    return null;
  }

  return {
    id,
    collectionId: String(payload?.collectionId ?? "").trim(),
    templateId: String(payload?.templateId ?? "").trim(),
    status: String(payload?.status ?? "pending"),
    telegramStickerSetName: String(payload?.telegramStickerSetName ?? "").trim() || null,
    telegramStickerSetTitle: String(payload?.telegramStickerSetTitle ?? "").trim() || null,
    telegramAddUrl: String(payload?.telegramAddUrl ?? "").trim() || null,
    errorMessage: String(payload?.errorMessage ?? "").trim() || null,
    createdAt: String(payload?.createdAt ?? "").trim() || null,
    updatedAt: String(payload?.updatedAt ?? "").trim() || null,
  };
}

function normalizeTonNftContract(payload: Partial<TonNftContract> | null | undefined): TonNftContract | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const status = String(payload.status ?? "").trim() || "not_prepared";
  const address = String(payload.address ?? "").trim() || null;

  return {
    status,
    address,
    ownerAddress: String(payload.ownerAddress ?? "").trim() || null,
    network: String(payload.network ?? "").trim() || "mainnet",
    collectionContentUrl: String(payload.collectionContentUrl ?? "").trim() || null,
    commonContentUrl: String(payload.commonContentUrl ?? "").trim() || null,
    lastOrderId: String(payload.lastOrderId ?? "").trim() || null,
    submittedAt: String(payload.submittedAt ?? "").trim() || null,
    deployedAt: String(payload.deployedAt ?? "").trim() || null,
    verification: payload.verification && typeof payload.verification === "object" ? payload.verification : null,
  };
}

function normalizeOnChainFulfillmentItem(payload: Partial<OnChainFulfillmentItem> | null | undefined): OnChainFulfillmentItem | null {
  const id = String(payload?.id ?? "").trim();

  if (!id) {
    return null;
  }

  return {
    id,
    collectionId: String(payload?.collectionId ?? "").trim(),
    paymentOrderId: String(payload?.paymentOrderId ?? "").trim() || null,
    walletAddress: String(payload?.walletAddress ?? "").trim(),
    walletLabel: String(payload?.walletLabel ?? "").trim() || null,
    tokenId: String(payload?.tokenId ?? "").trim() || `#${String(Math.max(0, Number(payload?.itemIndex) || 0) + 1).padStart(4, "0")}`,
    itemIndex: Math.max(0, Number(payload?.itemIndex) || 0),
    itemContentPath: String(payload?.itemContentPath ?? "").trim() || `${Math.max(0, Number(payload?.itemIndex) || 0)}.json`,
    amountTon: Math.max(0, Number(payload?.amountTon) || 0),
    status: String(payload?.status ?? "").trim() || "pending",
    createdAt: String(payload?.createdAt ?? "").trim() || null,
    preparedAt: String(payload?.preparedAt ?? "").trim() || null,
    submittedAt: String(payload?.submittedAt ?? "").trim() || null,
    ownerWalletAddress: String(payload?.ownerWalletAddress ?? "").trim() || null,
    itemAddress: String(payload?.itemAddress ?? "").trim() || null,
    checkedAt: String(payload?.checkedAt ?? "").trim() || null,
    fulfilledAt: String(payload?.fulfilledAt ?? "").trim() || null,
    verification: payload?.verification && typeof payload.verification === "object" ? payload.verification : null,
  };
}

function normalizeOnChainFulfillmentSummary(payload: Partial<OnChainFulfillmentSummary> | null | undefined): OnChainFulfillmentSummary {
  return {
    pending: Math.max(0, Number(payload?.pending) || 0),
    submitted: Math.max(0, Number(payload?.submitted) || 0),
    fulfilled: Math.max(0, Number(payload?.fulfilled) || 0),
    total: Math.max(0, Number(payload?.total) || 0),
    items: asArray<Partial<OnChainFulfillmentItem>>(payload?.items)
      .map((item) => normalizeOnChainFulfillmentItem(item))
      .filter((item): item is OnChainFulfillmentItem => Boolean(item)),
  };
}

function normalizeCollectionDetail(payload: Partial<CollectionDetail> | null | undefined): CollectionDetail | null {
  const id = String(payload?.id ?? "").trim();
  const slug = String(payload?.slug ?? "").trim() || id;
  const name = String(payload?.name ?? "").trim() || "Untitled Collection";

  if (!id) {
    return null;
  }

  const minted = Math.max(0, Number(payload?.minted) || 0);
  const total = Math.max(0, Number(payload?.total) || 0);
  const maxPerWallet = Math.max(0, Number(payload?.maxPerWallet) || 0);
  const walletMintedCount = Math.max(0, Number(payload?.walletMintedCount) || 0);
  const remainingPerWalletValue = Number(payload?.remainingPerWallet);
  const remainingPerWallet = Number.isFinite(remainingPerWalletValue)
    ? Math.max(0, remainingPerWalletValue)
    : Math.max(0, maxPerWallet - walletMintedCount);

  return {
    id,
    slug,
    kind: payload?.kind === "sticker_pack" ? "sticker_pack" : payload?.kind === "sbt" ? "sbt" : "nft",
    executionMode: payload?.executionMode === "on_chain" ? "on_chain" : "simulation",
    name,
    symbol: String(payload?.symbol ?? "").trim() || slug.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase() || "NFT",
    creator: String(payload?.creator ?? "").trim() || "Unknown Creator",
    verified: Boolean(payload?.verified),
    status: String(payload?.status ?? "").trim() || "Unknown",
    description: String(payload?.description ?? "").trim() || "Collection details are not available yet.",
    bannerImage: String(payload?.bannerImage ?? "").trim(),
    price: String(payload?.price ?? "").trim() || "0 TON",
    priceTon: Number(payload?.priceTon) || 0,
    minted,
    total,
    timeLeft: String(payload?.timeLeft ?? "").trim() || "TBA",
    maxPerWallet,
    contractAddress: String(payload?.contractAddress ?? "").trim(),
    tonNftContract: normalizeTonNftContract(payload?.tonNftContract),
    onChainFulfillment: normalizeOnChainFulfillmentSummary(payload?.onChainFulfillment),
    avatarText: String(payload?.avatarText ?? "").trim() || name.slice(0, 2).toUpperCase(),
    websiteUrl: String(payload?.websiteUrl ?? "").trim(),
    telegramUrl: String(payload?.telegramUrl ?? "").trim(),
    previewImages: asArray<string>(payload?.previewImages)
      .map((item) => String(item ?? "").trim())
      .filter(Boolean),
    previewItems: asArray<Partial<NftItemDraft>>(payload?.previewItems)
      .map((item) => normalizeNftItemDraft(item))
      .filter((item): item is NftItemDraft => Boolean(item)),
    salePhases: asArray<Partial<SalePhase>>(payload?.salePhases)
      .map((item, index) => normalizeSalePhase(item, index))
      .filter((item): item is SalePhase => Boolean(item)),
    recentMints: asArray<Partial<ActivityItem>>(payload?.recentMints)
      .map((item, index) => normalizeActivityItem(item, index))
      .filter((item): item is ActivityItem => Boolean(item)),
    walletMintedCount,
    remainingPerWallet,
    stickerCount: Math.max(0, Number(payload?.stickerCount) || 0),
    stickerFormat: String(payload?.stickerFormat ?? "").trim() || null,
    isExperimental: Boolean(payload?.isExperimental),
    stickerTemplate: normalizeStickerTemplate(payload?.stickerTemplate),
    latestStickerClaim: normalizeStickerClaim(payload?.latestStickerClaim),
    stickerClaimMode: payload?.stickerClaimMode === "live" ? "live" : "mock",
  };
}

function normalizeCollectionConfig(payload: Partial<CollectionConfig> | null | undefined): CollectionConfig {
  return {
    mode: payload?.mode === "upload" ? "upload" : "generate",
    name: String(payload?.name ?? "").trim(),
    symbol: String(payload?.symbol ?? "").trim(),
    description: String(payload?.description ?? "").trim(),
    priceTon: Math.max(0, Number(payload?.priceTon) || 0),
    totalSupply: Math.max(0, Number(payload?.totalSupply) || 0),
    royaltyPercent: Math.max(0, Number(payload?.royaltyPercent) || 0),
    maxPerWallet: Math.max(1, Number(payload?.maxPerWallet) || 1),
    websiteUrl: String(payload?.websiteUrl ?? "").trim() || null,
    telegramUrl: String(payload?.telegramUrl ?? "").trim() || null,
    options: {
      blindMint: Boolean(payload?.options?.blindMint),
      revealLater: Boolean(payload?.options?.revealLater),
      galleryMint: Boolean(payload?.options?.galleryMint),
    },
    traits: asArray<Partial<TraitGroup>>(payload?.traits)
      .map((group, index) => normalizeTraitGroup(group, index))
      .filter((group): group is TraitGroup => Boolean(group)),
    allowlistSegments: asArray<Partial<AllowlistSegment>>(payload?.allowlistSegments)
      .map((segment, index) => normalizeAllowlistSegment(segment, index))
      .filter((segment): segment is AllowlistSegment => Boolean(segment)),
    salePhases: asArray<Partial<SalePhase>>(payload?.salePhases)
      .map((phase, index) => normalizeSalePhase(phase, index))
      .filter((phase): phase is SalePhase => Boolean(phase)),
    updatedAt: String(payload?.updatedAt ?? "").trim() || null,
  };
}

function normalizeSourceAsset(payload: Partial<SourceAsset> | null | undefined): SourceAsset | null {
  const id = String(payload?.id ?? "").trim();

  if (!id) {
    return null;
  }

  return {
    id,
    collectionId: String(payload?.collectionId ?? "").trim() || null,
    ownerUserId: String(payload?.ownerUserId ?? "").trim() || null,
    ownerWalletAddress: String(payload?.ownerWalletAddress ?? "").trim() || null,
    kind: (String(payload?.kind ?? "").trim() || "other") as SourceAssetKind,
    provider: (String(payload?.provider ?? "").trim() || "local") as SourceAsset["provider"],
    originalName: String(payload?.originalName ?? "").trim() || "upload.bin",
    storageKey: String(payload?.storageKey ?? "").trim(),
    contentType: String(payload?.contentType ?? "").trim() || "application/octet-stream",
    sizeBytes: Math.max(0, Number(payload?.sizeBytes) || 0),
    checksumSha256: String(payload?.checksumSha256 ?? "").trim() || null,
    metadata: payload?.metadata && typeof payload.metadata === "object" ? payload.metadata as Record<string, unknown> : {},
    status: (String(payload?.status ?? "").trim() || "pending") as SourceAssetStatus,
    uploadedAt: String(payload?.uploadedAt ?? "").trim() || null,
    completedAt: String(payload?.completedAt ?? "").trim() || null,
    createdAt: String(payload?.createdAt ?? "").trim() || null,
    updatedAt: String(payload?.updatedAt ?? "").trim() || null,
  };
}

function normalizeUploadTarget(payload: Partial<UploadTarget> | null | undefined): UploadTarget | null {
  const url = String(payload?.url ?? "").trim();

  if (!url) {
    return null;
  }

  return {
    method: "PUT",
    url,
    expiresAt: String(payload?.expiresAt ?? "").trim() || new Date().toISOString(),
    headers: payload?.headers && typeof payload.headers === "object" ? payload.headers as Record<string, string> : {},
    maxBytes: Math.max(0, Number(payload?.maxBytes) || 0),
  };
}

function normalizeNftItemDraft(payload: Partial<NftItemDraft> | null | undefined): NftItemDraft | null {
  const id = String(payload?.id ?? "").trim();

  if (!id) {
    return null;
  }

  return {
    id,
    collectionId: String(payload?.collectionId ?? "").trim() || null,
    importJobId: String(payload?.importJobId ?? "").trim() || null,
    tokenIndex: Math.max(0, Number(payload?.tokenIndex) || 0),
    baseName: String(payload?.baseName ?? "").trim(),
    itemName: String(payload?.itemName ?? "").trim() || "Untitled Item",
    sourceImagePath: String(payload?.sourceImagePath ?? "").trim(),
    sourceMetadataPath: String(payload?.sourceMetadataPath ?? "").trim(),
    imageUrl: String(payload?.imageUrl ?? "").trim() || null,
    attributes: asArray<{ trait_type: string; value: unknown }>(payload?.attributes)
      .map((attribute) => ({
        trait_type: String(attribute?.trait_type ?? "").trim(),
        value: attribute?.value,
      }))
      .filter((attribute) => attribute.trait_type),
    metadata: payload?.metadata && typeof payload.metadata === "object" ? payload.metadata as Record<string, unknown> : {},
    createdAt: String(payload?.createdAt ?? "").trim() || null,
    updatedAt: String(payload?.updatedAt ?? "").trim() || null,
  };
}

function normalizeImportJob(payload: Partial<ImportJob> | null | undefined): ImportJob | null {
  const id = String(payload?.id ?? "").trim();

  if (!id) {
    return null;
  }

  return {
    id,
    collectionId: String(payload?.collectionId ?? "").trim() || null,
    ownerUserId: String(payload?.ownerUserId ?? "").trim() || null,
    ownerWalletAddress: String(payload?.ownerWalletAddress ?? "").trim() || null,
    mode: String(payload?.mode ?? "").trim() === "generate" ? "generate" : "upload",
    status: (String(payload?.status ?? "").trim() || "pending") as ImportJob["status"],
    progress: Math.max(0, Math.min(100, Number(payload?.progress) || 0)),
    inputAssetId: String(payload?.inputAssetId ?? "").trim() || null,
    resultSummary: payload?.resultSummary && typeof payload.resultSummary === "object" ? payload.resultSummary as Record<string, unknown> : {},
    error: String(payload?.error ?? "").trim() || null,
    createdAt: String(payload?.createdAt ?? "").trim() || null,
    startedAt: String(payload?.startedAt ?? "").trim() || null,
    finishedAt: String(payload?.finishedAt ?? "").trim() || null,
    updatedAt: String(payload?.updatedAt ?? "").trim() || null,
  };
}

function normalizePublishJob(payload: Partial<PublishJob> | null | undefined): PublishJob | null {
  const id = String(payload?.id ?? "").trim();

  if (!id) {
    return null;
  }

  return {
    id,
    collectionId: String(payload?.collectionId ?? "").trim(),
    ownerUserId: String(payload?.ownerUserId ?? "").trim() || null,
    ownerWalletAddress: String(payload?.ownerWalletAddress ?? "").trim() || null,
    status: (String(payload?.status ?? "").trim() || "pending") as PublishJob["status"],
    progress: Math.max(0, Math.min(100, Number(payload?.progress) || 0)),
    expectedVersion: Math.max(1, Number(payload?.expectedVersion) || 1),
    resultSummary: payload?.resultSummary && typeof payload.resultSummary === "object" ? payload.resultSummary as Record<string, unknown> : {},
    error: String(payload?.error ?? "").trim() || null,
    createdAt: String(payload?.createdAt ?? "").trim() || null,
    startedAt: String(payload?.startedAt ?? "").trim() || null,
    finishedAt: String(payload?.finishedAt ?? "").trim() || null,
    updatedAt: String(payload?.updatedAt ?? "").trim() || null,
  };
}

function normalizeManageCollection(payload: Partial<ManageCollection> | null | undefined): ManageCollection | null {
  const id = String(payload?.id ?? "").trim();

  if (!id) {
    return null;
  }

  const name = String(payload?.name ?? "").trim() || "Untitled Collection";

  return {
    id,
    kind: payload?.kind === "sticker_pack" ? "sticker_pack" : payload?.kind === "sbt" ? "sbt" : "nft",
    executionMode: payload?.executionMode === "on_chain" ? "on_chain" : "simulation",
    name,
    symbol: String(payload?.symbol ?? "").trim() || name.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase() || "NFT",
    slug: String(payload?.slug ?? "").trim() || id,
    status: String(payload?.status ?? "").trim() || "Draft",
    minted: Math.max(0, Number(payload?.minted) || 0),
    total: Math.max(0, Number(payload?.total) || 0),
    revenue: String(payload?.revenue ?? "").trim() || "0 TON",
    holders: String(payload?.holders ?? "").trim() || "0",
    activePhase: String(payload?.activePhase ?? "").trim() || "Draft",
    avatarText: String(payload?.avatarText ?? "").trim() || name.slice(0, 2).toUpperCase(),
    recentActivity: asArray<string>(payload?.recentActivity).map((item) => String(item ?? "").trim()).filter(Boolean),
    configVersion: Math.max(1, Number(payload?.configVersion) || 1),
    publishedAt: String(payload?.publishedAt ?? "").trim() || null,
    hasDraftChanges: Boolean(payload?.hasDraftChanges),
    activePublishJob: normalizePublishJob(payload?.activePublishJob as Partial<PublishJob> | null | undefined),
    contractAddress: String(payload?.contractAddress ?? "").trim(),
    tonNftContract: normalizeTonNftContract(payload?.tonNftContract),
    onChainFulfillment: normalizeOnChainFulfillmentSummary(payload?.onChainFulfillment),
    draftConfig: normalizeCollectionConfig(payload?.draftConfig),
    publishedConfig: payload?.publishedConfig ? normalizeCollectionConfig(payload.publishedConfig) : null,
    previewItems: asArray<Partial<NftItemDraft>>(payload?.previewItems)
      .map((item) => normalizeNftItemDraft(item))
      .filter((item): item is NftItemDraft => Boolean(item)),
    salePhases: asArray<Partial<SalePhase>>(payload?.salePhases)
      .map((phase, index) => normalizeSalePhase(phase, index))
      .filter((phase): phase is SalePhase => Boolean(phase)),
    allowlist: asArray<Partial<AllowlistEntry>>(payload?.allowlist)
      .map((entry) => normalizeAllowlistEntry(entry))
      .filter((entry): entry is AllowlistEntry => Boolean(entry)),
    analytics: {
      summary: asArray<{ label: string; value: string }>(payload?.analytics?.summary),
      velocity: asArray<number>(payload?.analytics?.velocity).map((value) => Number(value) || 0),
      funnel: asArray<{ label: string; value: string; percent: number }>(payload?.analytics?.funnel)
        .map((item) => ({
          label: String(item?.label ?? "").trim(),
          value: String(item?.value ?? "").trim(),
          percent: Math.max(0, Number(item?.percent) || 0),
        })),
    },
    links: {
      mintPage: String(payload?.links?.mintPage ?? "").trim(),
      shortLink: String(payload?.links?.shortLink ?? "").trim(),
      embedCode: String(payload?.links?.embedCode ?? "").trim(),
    },
    payouts: {
      available: String(payload?.payouts?.available ?? "").trim() || "0 TON",
      total: String(payload?.payouts?.total ?? "").trim() || "0 TON",
      splits: asArray<{ address: string; share: number }>(payload?.payouts?.splits)
        .map((split) => ({
          address: String(split?.address ?? "").trim(),
          share: Math.max(0, Number(split?.share) || 0),
        }))
        .filter((split) => split.address),
    },
    stickerCount: Math.max(0, Number(payload?.stickerCount) || 0),
    stickerFormat: String(payload?.stickerFormat ?? "").trim() || null,
    isExperimental: Boolean(payload?.isExperimental),
    stickerTemplate: normalizeStickerTemplate(payload?.stickerTemplate),
    stickerClaims: asArray<Partial<StickerClaim>>(payload?.stickerClaims)
      .map((claim) => normalizeStickerClaim(claim))
      .filter((claim): claim is StickerClaim => Boolean(claim)),
    stickerClaimMode: payload?.stickerClaimMode === "live" ? "live" : "mock",
  };
}

function normalizeHomeResponse(payload: Partial<HomeResponse> & { featuredCollections?: unknown }): HomeResponse {
  const featuredCollections = normalizeCollectionCards(payload.featuredCollections);
  const liveCollections = normalizeCollectionCards(payload.liveCollections);

  return {
    stats: asArray<HomeStat>(payload.stats),
    liveCollections: liveCollections.length > 0 ? liveCollections : featuredCollections,
    endingSoonCollections: normalizeCollectionCards(payload.endingSoonCollections),
    upcomingCollections: normalizeCollectionCards(payload.upcomingCollections),
    closedCollections: normalizeCollectionCards(payload.closedCollections),
    soldOutCollections: normalizeCollectionCards(payload.soldOutCollections),
    faqs: asArray<FaqItem>(payload.faqs),
    compatibility: asArray<CompatibilityItem>(payload.compatibility),
  };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;

    try {
      const payload = await response.json();
      message = payload?.error?.message || message;
    } catch {
      // Ignore non-JSON error payloads.
    }

    throw new Error(message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

function normalizeCollectionViewerKey(viewerKey: string | null | undefined) {
  const normalized = String(viewerKey ?? "guest").trim();
  return normalized || "guest";
}

function getCollectionCacheKey(id: string, viewerKey: string | null | undefined) {
  return `${String(id).trim()}::${normalizeCollectionViewerKey(viewerKey)}`;
}

function clearCollectionCache(id: string) {
  const prefix = `${String(id).trim()}::`;

  for (const key of collectionRequestCache.keys()) {
    if (key.startsWith(prefix)) {
      collectionRequestCache.delete(key);
    }
  }
}

function getCachedCollectionRequest(id: string, viewerKey: string | null | undefined, forceRefresh = false) {
  const collectionId = String(id).trim();
  const key = getCollectionCacheKey(collectionId, viewerKey);

  if (!forceRefresh) {
    const cachedRequest = collectionRequestCache.get(key);

    if (cachedRequest) {
      return cachedRequest;
    }
  }

  const nextRequest = request<{ collection?: Partial<CollectionDetail> | null }>(`/collections/${collectionId}`)
    .then((payload) => {
      const collection = normalizeCollectionDetail(payload?.collection);

      if (!collection) {
        throw new Error("Collection unavailable");
      }

      return { collection };
    })
    .catch((error) => {
      collectionRequestCache.delete(key);
      throw error;
    });

  collectionRequestCache.set(key, nextRequest);
  return nextRequest;
}

export const api = {
  async getSession() {
    return request<{ session: SessionState }>("/session");
  },
  async connectWallet(wallet: WalletSessionPayload) {
    return request<{ session: SessionState }>("/session/connect", {
      method: "POST",
      body: JSON.stringify(wallet),
    });
  },
  async disconnectWallet() {
    return request<{ session: SessionState }>("/session/disconnect", {
      method: "POST",
      body: JSON.stringify({}),
    });
  },
  async getTonProofPayload() {
    return request<TonProofChallenge>("/ton-connect/proof/payload");
  },
  async verifyTonProof(input: TonProofVerificationInput) {
    return request<{ session: SessionState }>("/ton-connect/proof/verify", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  async getHome() {
    const payload = await request<Partial<HomeResponse> & { featuredCollections?: CollectionCard[] }>("/home");
    return normalizeHomeResponse(payload);
  },
  async getTelegramStatus() {
    return request<TelegramBotStatus>("/telegram/status");
  },
  async validateTelegramInitData(initData: string) {
    return request<{ auth: TelegramValidatedInitData; session: SessionState; user: SessionState["user"] }>("/telegram/auth", {
      method: "POST",
      body: JSON.stringify({ initData }),
    });
  },
  async listCollections(search = "", status = "All", kind = "All") {
    const params = new URLSearchParams();

    if (search) {
      params.set("search", search);
    }

    if (status) {
      params.set("status", status);
    }

    if (kind) {
      params.set("kind", kind);
    }

    const payload = await request<{ items?: CollectionCard[]; collections?: CollectionCard[] } | CollectionCard[]>(`/collections?${params.toString()}`);
    const items = Array.isArray(payload)
      ? payload
      : payload?.items ?? payload?.collections ?? [];

    return { items: normalizeCollectionCards(items) };
  },
  async getCollection(id: string, options?: { forceRefresh?: boolean; viewerKey?: string | null }) {
    return getCachedCollectionRequest(id, options?.viewerKey, Boolean(options?.forceRefresh));
  },
  async prefetchCollection(id: string, options?: { viewerKey?: string | null }) {
    await getCachedCollectionRequest(id, options?.viewerKey, false);
  },
  async mintCollection(id: string, quantity: number, options?: { viewerKey?: string | null }) {
    const response = await request<{ collection: CollectionDetail; receipt: MintReceipt }>(`/collections/${id}/mint`, {
      method: "POST",
      body: JSON.stringify({ quantity }),
    });

    clearCollectionCache(id);

    const collection = normalizeCollectionDetail(response.collection);

    if (!collection) {
      throw new Error("Mint response did not include a valid collection");
    }

    if (options?.viewerKey) {
      collectionRequestCache.set(
        getCollectionCacheKey(id, options.viewerKey),
        Promise.resolve({ collection }),
      );
    }

    return {
      ...response,
      collection,
    };
  },
  async prepareMintTransaction(id: string, quantity: number) {
    return request<MintTransactionResponse>(`/collections/${id}/mint-transaction`, {
      method: "POST",
      body: JSON.stringify({ quantity }),
    });
  },
  async confirmMintTransaction(id: string, input: { orderId: string; quantity: number; boc: string }, options?: { viewerKey?: string | null }) {
    const response = await request<{ collection: CollectionDetail; receipt: MintReceipt }>(`/collections/${id}/mint-confirm`, {
      method: "POST",
      body: JSON.stringify(input),
    });

    clearCollectionCache(id);

    const collection = normalizeCollectionDetail(response.collection);

    if (!collection) {
      throw new Error("Mint response did not include a valid collection");
    }

    if (options?.viewerKey) {
      collectionRequestCache.set(
        getCollectionCacheKey(id, options.viewerKey),
        Promise.resolve({ collection }),
      );
    }

    return {
      ...response,
      collection,
    };
  },
  async prepareNftContractDeploy(id: string) {
    return request<NftContractDeployResponse>(`/collections/${id}/ton/deploy-transaction`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  },
  async confirmNftContractDeploy(id: string, input: { orderId: string; boc: string }) {
    const response = await request<{ collection?: Partial<ManageCollection> | null; contract?: Partial<TonNftContract> | null }>(`/collections/${id}/ton/deploy-confirm`, {
      method: "POST",
      body: JSON.stringify(input),
    });
    const collection = normalizeManageCollection(response.collection);
    const contract = normalizeTonNftContract(response.contract);

    if (!collection || !contract) {
      throw new Error("NFT contract deploy response is invalid");
    }

    return { collection, contract };
  },
  async refreshNftContractDeploy(id: string) {
    const response = await request<{ collection?: Partial<ManageCollection> | null; contract?: Partial<TonNftContract> | null }>(`/collections/${id}/ton/deploy-refresh`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    const collection = normalizeManageCollection(response.collection);
    const contract = normalizeTonNftContract(response.contract);

    if (!collection || !contract) {
      throw new Error("NFT contract refresh response is invalid");
    }

    return { collection, contract };
  },
  async prepareNftItemFulfillment(id: string, options?: { fulfillmentId?: string | null; limit?: number | null }) {
    return request<{ fulfillment: OnChainFulfillmentItem; fulfillments?: OnChainFulfillmentItem[]; transaction: TonConnectTransactionRequest }>(`/collections/${id}/ton/fulfillment-transaction`, {
      method: "POST",
      body: JSON.stringify({
        fulfillmentId: options?.fulfillmentId ?? null,
        limit: options?.limit ?? null,
      }),
    });
  },
  async confirmNftItemFulfillment(id: string, input: { fulfillmentId?: string; fulfillmentIds?: string[]; boc: string }) {
    const response = await request<{ collection?: Partial<ManageCollection> | null; onChainFulfillment?: Partial<OnChainFulfillmentSummary> | null }>(`/collections/${id}/ton/fulfillment-confirm`, {
      method: "POST",
      body: JSON.stringify(input),
    });
    const collection = normalizeManageCollection(response.collection);
    const onChainFulfillment = normalizeOnChainFulfillmentSummary(response.onChainFulfillment);

    if (!collection) {
      throw new Error("NFT fulfillment response is invalid");
    }

    return { collection, onChainFulfillment };
  },
  async refreshNftItemFulfillment(id: string, fulfillmentId?: string | null) {
    const response = await request<{
      collection?: Partial<ManageCollection> | null;
      onChainFulfillment?: Partial<OnChainFulfillmentSummary> | null;
      verification?: Record<string, unknown> | null;
    }>(`/collections/${id}/ton/fulfillment-refresh`, {
      method: "POST",
      body: JSON.stringify({ fulfillmentId: fulfillmentId ?? null }),
    });
    const collection = normalizeManageCollection(response.collection);
    const onChainFulfillment = normalizeOnChainFulfillmentSummary(response.onChainFulfillment);

    if (!collection) {
      throw new Error("NFT fulfillment refresh response is invalid");
    }

    return { collection, onChainFulfillment, verification: response.verification ?? null };
  },
  async getDashboard() {
    return request<DashboardResponse>("/dashboard");
  },
  async getManageCollection(id: string) {
    const response = await request<{ collection?: Partial<ManageCollection> | null }>(`/collections/${id}/manage`);
    const collection = normalizeManageCollection(response.collection);

    if (!collection) {
      throw new Error("Manage collection payload is invalid");
    }

    return { collection };
  },
  async createUploadPresign(input: CreateUploadPresignInput) {
    const response = await request<{
      asset?: Partial<SourceAsset> | null;
      upload?: Partial<UploadTarget> | null;
    }>("/uploads/presign", {
      method: "POST",
      body: JSON.stringify(input),
    });
    const asset = normalizeSourceAsset(response.asset);
    const upload = normalizeUploadTarget(response.upload);

    if (!asset || !upload) {
      throw new Error("Upload presign response is invalid");
    }

    return { asset, upload };
  },
  async uploadToTarget(upload: UploadTarget, body: Blob | ArrayBuffer | Uint8Array) {
    const response = await fetch(upload.url, {
      method: upload.method,
      credentials: "include",
      headers: upload.headers,
      body: body instanceof Uint8Array ? body : body,
    });

    if (!response.ok) {
      let message = `Upload failed with status ${response.status}`;

      try {
        const payload = await response.json();
        message = payload?.error?.message || message;
      } catch {
        // Ignore non-JSON error payloads.
      }

      throw new Error(message);
    }

    const payload = await response.json() as { asset?: Partial<SourceAsset> | null };
    const asset = normalizeSourceAsset(payload.asset);

    if (!asset) {
      throw new Error("Upload response is invalid");
    }

    return { asset };
  },
  async completeUpload(assetId: string, checksumSha256?: string | null) {
    const response = await request<{ asset?: Partial<SourceAsset> | null }>("/uploads/complete", {
      method: "POST",
      body: JSON.stringify({
        assetId,
        checksumSha256: checksumSha256 ?? null,
      }),
    });
    const asset = normalizeSourceAsset(response.asset);

    if (!asset) {
      throw new Error("Complete upload response is invalid");
    }

    return { asset };
  },
  async getUploadAsset(id: string) {
    const response = await request<{ asset?: Partial<SourceAsset> | null }>(`/uploads/${id}`);
    const asset = normalizeSourceAsset(response.asset);

    if (!asset) {
      throw new Error("Upload asset response is invalid");
    }

    return { asset };
  },
  async startImportJob(assetId: string, mode: "upload" | "generate") {
    const response = await request<{ job?: Partial<ImportJob> | null }>("/import-jobs", {
      method: "POST",
      body: JSON.stringify({ assetId, mode }),
    });
    const job = normalizeImportJob(response?.job);

    if (!job) {
      throw new Error("Import job response is invalid");
    }

    return { job };
  },
  async startUploadImport(assetId: string) {
    return this.startImportJob(assetId, "upload");
  },
  async getImportJob(id: string) {
    const response = await request<{
      job?: Partial<ImportJob> | null;
      items?: Array<Partial<NftItemDraft>>;
    }>(`/import-jobs/${id}`);

    const job = normalizeImportJob(response?.job);

    if (!job) {
      throw new Error("Import job payload is invalid");
    }

    return {
      job,
      items: asArray<Partial<NftItemDraft>>(response.items)
        .map((item) => normalizeNftItemDraft(item))
        .filter((item): item is NftItemDraft => Boolean(item)),
    };
  },
  async createCollection(input: CreateCollectionInput) {
    const response = await request<{ collection?: Partial<CollectionDetail> | null; job?: Partial<PublishJob> | null }>("/collections", {
      method: "POST",
      body: JSON.stringify(input),
    });

    const collection = normalizeCollectionDetail(response.collection);
    const job = response.job ? normalizePublishJob(response.job) : null;

    if (!collection) {
      throw new Error("Create collection response is invalid");
    }

    return { collection, job };
  },
  async updateCollectionConfig(id: string, input: CollectionConfig, expectedVersion: number) {
    const response = await request<{ collection?: Partial<ManageCollection> | null }>(`/collections/${id}/config`, {
      method: "PUT",
      body: JSON.stringify({
        ...input,
        expectedVersion,
      }),
    });
    const collection = normalizeManageCollection(response.collection);

    if (!collection) {
      throw new Error("Config update response is invalid");
    }

    return { collection };
  },
  async publishCollectionConfig(id: string, expectedVersion: number) {
    const response = await request<{ collection?: Partial<ManageCollection> | null; job?: Partial<PublishJob> | null }>(`/collections/${id}/publish`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion }),
    });
    const collection = normalizeManageCollection(response.collection);
    const job = normalizePublishJob(response.job);

    if (!collection || !job) {
      throw new Error("Config publish response is invalid");
    }

    return { collection, job };
  },
  async getPublishJob(id: string) {
    const response = await request<{ job?: Partial<PublishJob> | null; collection?: Partial<ManageCollection> | null }>(`/publish-jobs/${id}`);
    const job = normalizePublishJob(response.job);

    if (!job) {
      throw new Error("Publish job payload is invalid");
    }

    return {
      job,
      collection: response.collection ? normalizeManageCollection(response.collection) : null,
    };
  },
  async retryPublishJob(id: string) {
    const response = await request<{ job?: Partial<PublishJob> | null; collection?: Partial<ManageCollection> | null }>(`/publish-jobs/${id}/retry`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    const job = normalizePublishJob(response.job);

    if (!job) {
      throw new Error("Retry publish job response is invalid");
    }

    return {
      job,
      collection: response.collection ? normalizeManageCollection(response.collection) : null,
    };
  },
  async cancelPublishJob(id: string) {
    const response = await request<{ job?: Partial<PublishJob> | null; collection?: Partial<ManageCollection> | null }>(`/publish-jobs/${id}/cancel`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    const job = normalizePublishJob(response.job);

    if (!job) {
      throw new Error("Cancel publish job response is invalid");
    }

    return {
      job,
      collection: response.collection ? normalizeManageCollection(response.collection) : null,
    };
  },
  async replaceAllowlist(id: string, entries: Array<{ address: string; limit: number }>) {
    return request<{ allowlist: Array<{ address: string; limit: number }> }>(`/collections/${id}/allowlist`, {
      method: "PUT",
      body: JSON.stringify({ entries }),
    });
  },
  async createStickerTemplate(input: { title: string; description?: string; format?: string }) {
    const response = await request<{ template?: Partial<StickerTemplate> | null }>("/stickers/templates", {
      method: "POST",
      body: JSON.stringify(input),
    });
    const template = normalizeStickerTemplate(response.template);

    if (!template) {
      throw new Error("Sticker template response is invalid");
    }

    return { template };
  },
  async getStickerTemplate(id: string) {
    const response = await request<{ template?: Partial<StickerTemplate> | null }>(`/stickers/templates/${id}`);
    const template = normalizeStickerTemplate(response.template);

    if (!template) {
      throw new Error("Sticker template payload is invalid");
    }

    return { template };
  },
  async updateStickerTemplate(id: string, input: Partial<Pick<StickerTemplate, "title" | "description" | "format" | "heroStickerAssetId" | "coverAssetId">>) {
    const response = await request<{ template?: Partial<StickerTemplate> | null }>(`/stickers/templates/${id}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
    const template = normalizeStickerTemplate(response.template);

    if (!template) {
      throw new Error("Sticker template update response is invalid");
    }

    return { template };
  },
  async validateStickerSource(input: { sourceAssetId: string; emojiList?: string[] }) {
    return request<Record<string, unknown>>("/stickers/validate", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  async attachStickerTemplateAssets(id: string, input: {
    sourceAssetId?: string;
    sourceAssetIds?: string[];
    replaceExisting?: boolean;
    emojiList?: string[];
    keywords?: string[];
    title?: string;
  }) {
    const response = await request<{ template?: Partial<StickerTemplate> | null }>(`/stickers/templates/${id}/assets`, {
      method: "POST",
      body: JSON.stringify(input),
    });
    const template = normalizeStickerTemplate(response.template);

    if (!template) {
      throw new Error("Sticker asset attach response is invalid");
    }

    return { template };
  },
  async reorderStickerTemplateAssets(id: string, assetIds: string[]) {
    const response = await request<{ template?: Partial<StickerTemplate> | null }>(`/stickers/templates/${id}/reorder`, {
      method: "POST",
      body: JSON.stringify({ assetIds }),
    });
    const template = normalizeStickerTemplate(response.template);

    if (!template) {
      throw new Error("Sticker asset reorder response is invalid");
    }

    return { template };
  },
  async updateStickerAsset(id: string, input: { title?: string; emojiList?: string[]; keywords?: string[] }) {
    const response = await request<{ template?: Partial<StickerTemplate> | null }>(`/sticker-assets/${id}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
    const template = normalizeStickerTemplate(response.template);

    if (!template) {
      throw new Error("Sticker asset update response is invalid");
    }

    return { template };
  },
  async publishStickerTemplate(id: string) {
    const response = await request<{ template?: Partial<StickerTemplate> | null }>(`/stickers/templates/${id}/publish`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    const template = normalizeStickerTemplate(response.template);

    if (!template) {
      throw new Error("Sticker template publish response is invalid");
    }

    return { template };
  },
  async generateStickerTemplateTgs(input: {
    templateId: string;
    prompt: string;
    action?: string;
    mood?: string;
    count?: number;
  }) {
    const response = await request<{
      template?: Partial<StickerTemplate> | null;
      assets?: Array<Partial<StickerAsset>> | null;
    }>(`/stickers/templates/${input.templateId}/tgs-generate`, {
      method: "POST",
      body: JSON.stringify(input),
    });
    const template = normalizeStickerTemplate(response.template);

    if (!template) {
      throw new Error("TGS generation response is invalid");
    }

    return {
      template,
      assets: asArray<Partial<StickerAsset>>(response.assets)
        .map((asset) => normalizeStickerAsset(asset))
        .filter((asset): asset is StickerAsset => Boolean(asset)),
    };
  },
  async createStickerGenerationJobs(input: {
    templateId: string;
    prompt: string;
    style?: string;
    emotion?: string;
    action?: string;
    backgroundMode?: string;
    negativePrompt?: string;
    count?: number;
    referenceAssetId?: string | null;
    referenceAssetIds?: string[];
    useFastModel?: boolean;
  }) {
    const response = await request<{ jobs?: Array<Partial<StickerGenerationJob>> | null }>("/stickers/generation-jobs", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return {
      jobs: asArray<Partial<StickerGenerationJob>>(response.jobs)
        .map((job) => normalizeStickerGenerationJob(job))
        .filter((job): job is StickerGenerationJob => Boolean(job)),
    };
  },
  async getStickerGenerationJob(id: string) {
    const response = await request<{ job?: Partial<StickerGenerationJob> | null }>(`/stickers/generation-jobs/${id}`);
    const job = normalizeStickerGenerationJob(response.job);

    if (!job) {
      throw new Error("Sticker generation job payload is invalid");
    }

    return { job };
  },
  async claimStickerPack(collectionId: string) {
    const response = await request<{
      claim?: Partial<StickerClaim> | null;
      botStartUrl?: string | null;
      mode?: "mock" | "live";
    }>(`/collections/${collectionId}/claim-sticker-pack`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    const claim = normalizeStickerClaim(response.claim);

    if (!claim) {
      throw new Error("Sticker claim response is invalid");
    }

    return {
      claim,
      botStartUrl: String(response.botStartUrl ?? "").trim() || null,
      mode: response.mode === "live" ? "live" : "mock",
    };
  },
  async getStickerClaim(id: string) {
    const response = await request<{
      claim?: Partial<StickerClaim> | null;
      mode?: "mock" | "live";
    }>(`/sticker-claims/${id}`);
    const claim = normalizeStickerClaim(response.claim);

    if (!claim) {
      throw new Error("Sticker claim payload is invalid");
    }

    return {
      claim,
      mode: response.mode === "live" ? "live" : "mock",
    };
  },
  async listStickerPacks() {
    const payload = await request<{ items?: Array<Partial<CollectionCard>> | null }>("/sticker-packs");
    return {
      items: normalizeCollectionCards(payload.items),
    };
  },
};
