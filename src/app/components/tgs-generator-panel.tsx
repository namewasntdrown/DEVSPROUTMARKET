import { useMemo, useRef, useState } from "react";
import type { PointerEvent } from "react";
import {
  Brush,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  Film,
  Hand,
  HeartHandshake,
  Heart,
  Layers3,
  Loader2,
  Maximize2,
  Palette,
  RefreshCw,
  Sparkles,
  PackageOpen,
  Ticket,
  Trophy,
  Users,
  X,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

const PACK_TYPES = [
  {
    id: "story",
    name: "Story",
    desc: "Ticket, chest, hero, finale",
    promptPrefix: "premium Telegram sticker story pack with a golden ticket, treasure chest, mascot hero, electric anger, prize celebration, and warm ending",
    icon: Ticket,
  },
  {
    id: "mascot",
    name: "Hero",
    desc: "One character, six reactions",
    promptPrefix: "single premium mascot character, consistent design across all stickers",
    icon: Sparkles,
  },
  {
    id: "duo",
    name: "Duo",
    desc: "Two characters, shared moments",
    promptPrefix: "two cute mascot characters, consistent duo design across all stickers",
    icon: Users,
  },
  {
    id: "meme",
    name: "Meme",
    desc: "Props, attitude, punchy shapes",
    promptPrefix: "funny meme-style mascot sticker pack with bold readable props",
    icon: Zap,
  },
  {
    id: "soft",
    name: "Soft",
    desc: "Warm, cute, emotional",
    promptPrefix: "soft cute affectionate mascot sticker pack with warm expressive poses",
    icon: HeartHandshake,
  },
] as const;

const PACK_SLOTS = [
  { id: "ticket", name: "Ticket", detail: "golden flip", action: "gold_ticket", effect: "sparkles", accent: "bg-amber-400", soft: "bg-amber-50", ink: "text-amber-600", icon: Ticket },
  { id: "chest", name: "Chest", detail: "opens with glow", action: "treasure_chest", effect: "sparkles", accent: "bg-orange-500", soft: "bg-orange-50", ink: "text-orange-600", icon: PackageOpen },
  { id: "hero", name: "Hero", detail: "waves hello", action: "wave", effect: "motion_lines", accent: "bg-sky-500", soft: "bg-sky-50", ink: "text-sky-600", icon: Hand },
  { id: "electric", name: "Zap", detail: "electric angry", action: "electric_angry", effect: "auto", accent: "bg-rose-500", soft: "bg-rose-50", ink: "text-rose-600", icon: Zap },
  { id: "prize", name: "Prize", detail: "celebration burst", action: "celebration", effect: "sparkles", accent: "bg-emerald-400", soft: "bg-emerald-50", ink: "text-emerald-600", icon: Trophy },
  { id: "love", name: "Love", detail: "warm ending", action: "heart_hug", effect: "hearts", accent: "bg-pink-500", soft: "bg-pink-50", ink: "text-pink-600", icon: Heart },
] as const;

const PROMPT_CHIPS = [
  "cute hoodie mascot",
  "luxury duck chef",
  "two friends hugging",
  "streetwear character",
  "soft sleepy pet",
] as const;

const MOTION_PREVIEW_STYLES = `
@keyframes onmint-ticket { 0%,100% { transform: rotate(-3deg) scaleX(1); } 35% { transform: rotate(5deg) scaleX(.18); } 60% { transform: rotate(-2deg) scaleX(.95); } }
@keyframes onmint-chest { 0%,100% { transform: translateY(0) scale(1); } 40% { transform: translateY(-7px) scale(1.04); } 70% { transform: translateY(2px) scale(.99); } }
@keyframes onmint-hero { 0%,100% { transform: rotate(-2deg) translateY(0); } 35% { transform: rotate(7deg) translateY(-5px); } 65% { transform: rotate(-5deg) translateY(2px); } }
@keyframes onmint-electric { 0%,100% { transform: translateX(0) rotate(0); filter: saturate(1); } 20% { transform: translateX(-3px) rotate(-2deg); } 40% { transform: translateX(3px) rotate(2deg); filter: saturate(1.35); } 60% { transform: translateX(-2px) rotate(-1deg); } }
@keyframes onmint-prize { 0%,100% { transform: translateY(0) scale(1); } 35% { transform: translateY(-8px) scale(1.08); } 70% { transform: translateY(2px) scale(.98); } }
@keyframes onmint-love { 0%,100% { transform: scale(1); } 45% { transform: scale(1.08); } }
.onmint-motion-ticket { animation: onmint-ticket 1.45s ease-in-out infinite; transform-origin: 50% 50%; }
.onmint-motion-chest { animation: onmint-chest 1.2s ease-in-out infinite; transform-origin: 50% 80%; }
.onmint-motion-hero { animation: onmint-hero 1.35s ease-in-out infinite; transform-origin: 56% 72%; }
.onmint-motion-electric { animation: onmint-electric .55s ease-in-out infinite; transform-origin: 50% 70%; }
.onmint-motion-prize { animation: onmint-prize 1.05s ease-in-out infinite; transform-origin: 50% 72%; }
.onmint-motion-love { animation: onmint-love 1.15s ease-in-out infinite; transform-origin: 50% 70%; }
.onmint-chip-scroll { scrollbar-width: none; }
.onmint-chip-scroll::-webkit-scrollbar { display: none; }
`;

type PackTypeId = (typeof PACK_TYPES)[number]["id"];
type Slot = (typeof PACK_SLOTS)[number];
type SlotId = Slot["id"];
type LoadingState = "plan" | "art" | "pack" | null;
type RecraftPrompt = {
  kind?: string;
  preset?: { id?: string; action?: string; mood?: string; effect?: string };
  prompt?: string;
};
type RecraftPlan = {
  configured?: boolean;
  model?: string;
  estimatedImages?: number;
  estimatedUsd?: number;
  prompts?: RecraftPrompt[];
};
type RecraftAsset = {
  kind?: string;
  preset?: { id?: string };
  svg?: string;
  analysis?: { score?: number; warnings?: string[] };
};
type RecraftArtResult = {
  dryRun?: boolean;
  reason?: string;
  plan?: RecraftPlan;
  assets?: RecraftAsset[];
};

function downloadUrl(url: string, filename: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function revokeObjectUrl(url: string | null) {
  if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
}

async function readErrorJson(response: Response): Promise<string> {
  try {
    const data = await response.json();
    return data?.error?.message ?? response.statusText;
  } catch {
    return response.statusText;
  }
}

function svgDataUrl(svg?: string) {
  const value = String(svg || "").trim();

  if (!value.startsWith("<svg") || value.length > 700_000) {
    return "";
  }

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(value)}`;
}

function formatUsd(value?: number) {
  if (!Number.isFinite(value)) return "$0.00";
  return `$${Number(value).toFixed(2)}`;
}

function scoreLabel(asset?: RecraftAsset) {
  const score = asset?.analysis?.score;
  return Number.isFinite(score) ? `${score}/100` : "queued";
}

function motionClass(slot: Slot) {
  return `onmint-motion-${slot.id}`;
}

function packStatus({ planned, artCount, hasPartsSheet, lastBytes }: { planned: boolean; artCount: number; hasPartsSheet: boolean; lastBytes: number | null }) {
  if (lastBytes) return "Exported";
  if (hasPartsSheet) return "Parts ready";
  if (artCount > 0) return "Review";
  if (planned) return "Ready";
  return "Draft";
}

function StagePill({ icon: Icon, label, state }: { icon: LucideIcon; label: string; state: "idle" | "active" | "done" }) {
  const active = state === "active";
  const done = state === "done";

  return (
    <div className={`flex min-w-0 items-center gap-2 rounded-full border px-3 py-2 ${active ? "border-primary/60 bg-primary/10" : done ? "border-emerald-400/30 bg-emerald-400/10" : "border-border bg-secondary/30"}`}>
      {active ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" /> : done ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
      <span className={`truncate text-[11px] ${active || done ? "text-foreground" : "text-muted-foreground"}`}>{label}</span>
    </div>
  );
}

function EmptyArtwork({ slot, large, planned, loadingArt }: { slot: Slot; large?: boolean; planned?: boolean; loadingArt?: boolean }) {
  const Icon = slot.icon;
  const status = loadingArt ? "Rendering" : planned ? "Queued" : "Template";

  return (
    <div className={`relative h-full w-full overflow-hidden rounded-[24px] bg-[#f6f7f8] ${loadingArt ? "animate-pulse" : ""}`}>
      <div className="absolute inset-3 rounded-[22px] border border-slate-200 bg-white shadow-sm" />
      <div className="absolute left-5 top-5 z-10 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-900 shadow-sm">
        {status}
      </div>
      <div className={`absolute left-1/2 top-1/2 flex ${large ? "h-24 w-24" : "h-16 w-16"} -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[28px] ${slot.soft} shadow-[inset_0_-10px_0_rgba(15,23,42,0.04)]`}>
        {loadingArt ? <Loader2 className={`h-8 w-8 animate-spin ${slot.ink}`} /> : <Icon className={`${large ? "h-11 w-11" : "h-8 w-8"} ${slot.ink} ${motionClass(slot)}`} strokeWidth={2.3} />}
      </div>
      <div className="absolute inset-x-7 bottom-8 flex items-center justify-center gap-1.5">
        <span className={`h-1.5 w-12 rounded-full ${slot.accent}`} />
        <span className="h-1.5 w-7 rounded-full bg-slate-200" />
        <span className="h-1.5 w-4 rounded-full bg-slate-200" />
      </div>
      {planned && (
        <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
          <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
          <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
        </div>
      )}
    </div>
  );
}

function StickerArtwork({
  slot,
  asset,
  large = false,
  planned = false,
  loadingArt = false,
}: {
  slot: Slot;
  asset?: RecraftAsset;
  large?: boolean;
  planned?: boolean;
  loadingArt?: boolean;
}) {
  const src = svgDataUrl(asset?.svg);

  return (
    <div className={`relative overflow-hidden rounded-[24px] bg-white ${large ? "aspect-[1.22]" : "aspect-[1.05]"}`}>
      {src ? (
        <>
          <div className="absolute left-4 top-4 z-10 rounded-full bg-white/90 px-3 py-1.5 text-[11px] font-semibold text-slate-900 shadow-sm">
            SVG ready
          </div>
          <img src={src} alt="" className={`h-full w-full object-contain p-4 ${motionClass(slot)}`} />
        </>
      ) : (
        <EmptyArtwork slot={slot} large={large} planned={planned} loadingArt={loadingArt} />
      )}
    </div>
  );
}

function StickerCard({
  slot,
  asset,
  selected,
  planned,
  loadingArt,
  onSelect,
}: {
  slot: Slot;
  asset?: RecraftAsset;
  selected: boolean;
  planned: boolean;
  loadingArt: boolean;
  onSelect: () => void;
}) {
  const ready = Boolean(asset);
  const status = ready ? "Ready" : loadingArt ? "Rendering" : planned ? "Queued" : "Slot";
  const score = asset?.analysis?.score;
  const progress = ready ? Math.max(28, Math.min(100, score ?? 80)) : loadingArt ? 58 : planned ? 30 : 12;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`min-w-0 rounded-[28px] border bg-white p-2.5 text-left text-slate-950 shadow-sm transition active:scale-[0.99] ${selected ? "border-primary ring-2 ring-primary/30" : "border-white/70"}`}
    >
      <StickerArtwork slot={slot} asset={asset} planned={planned} loadingArt={loadingArt} />
      <div className="mt-3 px-0.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 text-[15px] font-semibold leading-tight">{slot.name}</div>
          <div className={`shrink-0 rounded-full px-2 py-1 text-[10px] ${ready ? "bg-emerald-50 text-emerald-600" : loadingArt ? "bg-blue-50 text-blue-600" : planned ? "bg-slate-100 text-slate-500" : "bg-slate-100 text-slate-400"}`}>
            {status}
          </div>
        </div>
        <div className="mt-1 truncate text-[11px] text-slate-500">{slot.detail}</div>
        {ready && (
          <div className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] ${slot.soft} ${slot.ink}`}>
            {slot.action.replace(/_/g, " ")}
          </div>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
          <div className={`h-full rounded-full ${slot.accent}`} style={{ width: `${progress}%` }} />
        </div>
        <div className="w-11 text-right text-[10px] text-slate-500">{scoreLabel(asset)}</div>
      </div>
    </button>
  );
}

function ReviewOverlay({ slot, asset, onClose }: { slot: Slot; asset?: RecraftAsset; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-6">
      <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-card p-3 shadow-2xl">
        <div className="mb-3 flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <div className="truncate text-sm text-foreground">{slot.name}</div>
            <div className="truncate text-[11px] text-muted-foreground">{slot.detail}</div>
          </div>
          <button type="button" onClick={onClose} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-secondary/40">
            <X className="h-4 w-4 text-foreground" />
          </button>
        </div>
        <StickerArtwork slot={slot} asset={asset} large planned />
        <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
          <div className="rounded-2xl bg-secondary/50 px-3 py-2">
            <div className="text-muted-foreground">Action</div>
            <div className="mt-0.5 truncate text-foreground">{slot.action}</div>
          </div>
          <div className="rounded-2xl bg-secondary/50 px-3 py-2">
            <div className="text-muted-foreground">Effect</div>
            <div className="mt-0.5 truncate text-foreground">{slot.effect}</div>
          </div>
          <div className="rounded-2xl bg-secondary/50 px-3 py-2">
            <div className="text-muted-foreground">Score</div>
            <div className="mt-0.5 truncate text-foreground">{scoreLabel(asset)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TgsGeneratorPanel() {
  const actionLockRef = useRef(false);
  const downloadUrlRef = useRef<string | null>(null);
  const [prompt, setPrompt] = useState("cute monkey mascot in premium Telegram sticker style");
  const [packType, setPackType] = useState<PackTypeId>("story");
  const [selectedSlotId, setSelectedSlotId] = useState<SlotId>("ticket");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [loading, setLoading] = useState<LoadingState>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastBytes, setLastBytes] = useState<number | null>(null);
  const [downloadInfo, setDownloadInfo] = useState<{ url: string; filename: string } | null>(null);
  const [recraftPlan, setRecraftPlan] = useState<RecraftPlan | null>(null);
  const [artResult, setArtResult] = useState<RecraftArtResult | null>(null);

  const selectedPackType = PACK_TYPES.find((item) => item.id === packType) ?? PACK_TYPES[0];
  const selectedSlot = PACK_SLOTS.find((slot) => slot.id === selectedSlotId) ?? PACK_SLOTS[0];
  const preparedPrompt = useMemo(() => `${selectedPackType.promptPrefix}. ${prompt}`.replace(/\s+/g, " ").trim(), [prompt, selectedPackType.promptPrefix]);
  const planned = Boolean(recraftPlan);
  const assets = artResult?.assets ?? [];
  const artCount = assets.length;
  const finalAssets = assets.filter((asset) => asset.kind === "final" && String(asset.svg || "").trim().startsWith("<svg"));
  const partsAsset = assets.find((asset) => asset.kind === "parts" && String(asset.svg || "").trim().startsWith("<svg"));
  const hasPartsSheet = Boolean(partsAsset?.svg);
  const previewAssets = new Map(finalAssets.map((asset) => [asset.preset?.id, asset]));
  const heroAsset = finalAssets[0];
  const selectedAsset = previewAssets.get(selectedSlot.id) ?? heroAsset;
  const estimatedImages = recraftPlan?.estimatedImages ?? 6;
  const estimatedCost = recraftPlan?.estimatedUsd ?? 1.8;
  const status = loading === "art" ? "Generating" : loading === "pack" ? "Exporting" : packStatus({ planned, artCount, hasPartsSheet, lastBytes });
  const mainAction = hasPartsSheet || finalAssets.length > 0
    ? { label: lastBytes ? "Download ZIP again" : "Export TGS pack", icon: Download, fn: "pack" as const }
    : { label: "Generate animated pack", icon: Sparkles, fn: "art" as const };
  const MainActionIcon = mainAction.icon;
  const helperText = loading === "art"
    ? "Generating six Recraft vector stickers. Keep this screen open."
    : loading === "pack"
      ? "Building Telegram TGS files and preparing a ZIP download."
      : lastBytes
        ? "Done. The ZIP contains six animated Telegram-ready .tgs stickers."
        : finalAssets.length > 0
        ? "Art is ready. Review the previews, then export the animated TGS pack."
        : "One tap generates Recraft V4 Pro Vector art, adds OnMint motion/effects, and downloads six Telegram-ready TGS stickers.";

  const exportPackFromAssets = async (sourceAssets: RecraftAsset[]) => {
    const sourceFinalAssets = sourceAssets.filter((asset) => asset.kind === "final" && String(asset.svg || "").trim().startsWith("<svg"));
    const sourcePartsAsset = sourceAssets.find((asset) => asset.kind === "parts" && String(asset.svg || "").trim().startsWith("<svg"));
    const hasPartsRig = Boolean(sourcePartsAsset?.svg);
    const hasRecraftArt = sourceFinalAssets.length > 0;
    const stickers = hasRecraftArt
      ? PACK_SLOTS.map((slot, index) => {
          const asset = sourceFinalAssets.find((item) => item.preset?.id === slot.id) ?? sourceFinalAssets[index];
          return asset?.svg
            ? {
                name: `${String(index + 1).padStart(2, "0")}_${slot.id}`,
                svg: asset.svg,
                action: slot.action,
                effect: slot.effect,
                internalMotion: slot.id === "chest" || slot.id === "hero",
              }
            : null;
        }).filter(Boolean)
      : [];
    const rigStickers = PACK_SLOTS.map((slot, index) => ({
      name: `${String(index + 1).padStart(2, "0")}_${slot.id}`,
      action: slot.action,
      effect: slot.effect,
    }));

    if (hasRecraftArt) {
      const response = await fetch("/api/tgs/from-svg-pack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stickers, compiler: "visual" }),
      });

      if (!response.ok) {
        throw new Error(await readErrorJson(response));
      }

      const blob = await response.blob();
      const filename = "onmint_recraft_tgs_pack.zip";
      const objectUrl = URL.createObjectURL(blob);
      revokeObjectUrl(downloadUrlRef.current);
      downloadUrlRef.current = objectUrl;
      setDownloadInfo({ url: objectUrl, filename });
      setLastBytes(blob.size);
      downloadUrl(objectUrl, filename);
      return;
    }

    if (hasPartsRig) {
      const response = await fetch("/api/tgs/from-puppet-rig-pack-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partsSvg: sourcePartsAsset?.svg, stickers: rigStickers, includeFaceParts: true }),
      });

      if (!response.ok) {
        throw new Error(await readErrorJson(response));
      }

      const data = await response.json();
      const filename = String(data?.filename || "onmint_rigged_tgs_pack.zip");
      const url = String(data?.downloadUrl || "");

      if (!url) {
        throw new Error("TGS export finished, but download link was not returned.");
      }

      revokeObjectUrl(downloadUrlRef.current);
      downloadUrlRef.current = null;
      setDownloadInfo({ url, filename });
      setLastBytes(Number(data?.sizeBytes) || null);
      downloadUrl(url, filename);
      return;
    }

    const response = await fetch("/api/tgs/generate-pack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: preparedPrompt, count: 6 }),
    });

    if (!response.ok) {
      throw new Error(await readErrorJson(response));
    }

    const blob = await response.blob();
    const filename = "onmint_tgs_pack.zip";
    const objectUrl = URL.createObjectURL(blob);
    revokeObjectUrl(downloadUrlRef.current);
    downloadUrlRef.current = objectUrl;
    setDownloadInfo({ url: objectUrl, filename });
    setLastBytes(blob.size);
    downloadUrl(objectUrl, filename);
  };

  const generateArt = async () => {
    setLoading("art");
    setError(null);
    setLastBytes(null);
    setArtResult(null);
    setRecraftPlan(null);
    revokeObjectUrl(downloadUrlRef.current);
    downloadUrlRef.current = null;
    setDownloadInfo(null);

    try {
      const response = await fetch("/api/recraft/vector-sticker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: preparedPrompt, mode: "visual_pack", count: 6, responseFormat: "b64_json" }),
      });

      if (!response.ok) {
        setError(await readErrorJson(response));
        return;
      }

      const data = await response.json();
      const readyAssets = Array.isArray(data.assets)
        ? data.assets.filter((asset: RecraftAsset) => String(asset?.svg || "").trim().startsWith("<svg"))
        : [];

      if (!data.dryRun && readyAssets.length === 0) {
        setError("Recraft returned no SVG assets. Try a simpler prompt or retry generation.");
        return;
      }

      setArtResult(data);
      setRecraftPlan(data.plan ?? recraftPlan);
      const firstReady = PACK_SLOTS.find((slot) => data.assets?.some((asset: RecraftAsset) => asset.kind === "final" && asset.preset?.id === slot.id));
      if (firstReady) setSelectedSlotId(firstReady.id);

      const generatedAssets = Array.isArray(data.assets) ? data.assets : [];
      const generatedFinalArt = generatedAssets.some((asset: RecraftAsset) => asset.kind === "final" && String(asset.svg || "").trim().startsWith("<svg"));
      const generatedParts = generatedAssets.some((asset: RecraftAsset) => asset.kind === "parts" && String(asset.svg || "").trim().startsWith("<svg"));
      if (generatedFinalArt || generatedParts) {
        setLoading("pack");
        await exportPackFromAssets(generatedAssets);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate animated pack");
    } finally {
      setLoading(null);
    }
  };

  const generatePack = async () => {
    setLoading("pack");
    setError(null);

    try {
      await exportPackFromAssets(assets);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate pack");
    } finally {
      setLoading(null);
    }
  };

  const handlePrimaryAction = () => {
    if (actionLockRef.current || loading !== null || !prompt.trim()) return;
    actionLockRef.current = true;
    window.setTimeout(() => {
      actionLockRef.current = false;
    }, 900);

    if (mainAction.fn === "pack") void generatePack();
    if (mainAction.fn === "art") void generateArt();
  };

  const handlePrimaryPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    handlePrimaryAction();
  };

  return (
    <section className="space-y-4">
      <style>{MOTION_PREVIEW_STYLES}</style>
      {reviewOpen && <ReviewOverlay slot={selectedSlot} asset={selectedAsset} onClose={() => setReviewOpen(false)} />}

      <div className="overflow-hidden rounded-3xl border border-border bg-card">
        <div className="border-b border-border bg-secondary/20 p-4">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10">
                <Brush className="h-5 w-5 text-primary" />
              </div>
              <div className="min-w-0">
                <div className="text-base text-foreground">AI Sticker Pack</div>
                <div className="truncate text-[11px] text-muted-foreground">Recraft art, OnMint motion</div>
              </div>
            </div>
            <div className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] text-primary">{status}</div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <StagePill icon={Palette} label="Brief" state={prompt.trim() ? "done" : "idle"} />
            <StagePill icon={Sparkles} label="Art" state={loading === "art" ? "active" : finalAssets.length > 0 ? "done" : "idle"} />
            <StagePill icon={Layers3} label="Motion" state={loading === "pack" ? "active" : finalAssets.length > 0 || hasPartsSheet ? "done" : "idle"} />
            <StagePill icon={Film} label="TGS" state={loading === "pack" ? "active" : lastBytes ? "done" : "idle"} />
          </div>
        </div>

        <div className="space-y-4 p-4">
          <div className="grid grid-cols-2 gap-2">
            {PACK_TYPES.map((item) => {
              const Icon = item.icon;
              const selected = item.id === packType;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPackType(item.id)}
                  className={`min-w-0 rounded-2xl border p-3 text-left transition active:scale-[0.99] ${selected ? "border-primary/60 bg-primary/10" : "border-border bg-secondary/30"}`}
                >
                  <div className="flex items-center gap-2">
                    <Icon className={selected ? "h-4 w-4 text-primary" : "h-4 w-4 text-muted-foreground"} />
                    <span className="truncate text-xs text-foreground">{item.name}</span>
                  </div>
                  <div className="mt-1 truncate text-[10px] text-muted-foreground">{item.desc}</div>
                </button>
              );
            })}
          </div>

          <div className="space-y-2">
            <label className="block text-[11px] text-muted-foreground">
              Pack idea
              <textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                rows={3}
                placeholder="cute character, black hoodie, expressive face"
                className="mt-1 w-full resize-none rounded-2xl border border-border bg-input-background px-3 py-3 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </label>
            <div className="onmint-chip-scroll flex gap-1.5 overflow-x-auto pb-1">
              {PROMPT_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setPrompt(chip)}
                  className="shrink-0 rounded-full border border-border bg-secondary/30 px-3 py-1.5 text-[11px] text-muted-foreground active:border-primary/40"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-[11px]">
            <div className="rounded-2xl bg-secondary/40 px-3 py-2">
              <div className="text-muted-foreground">Art</div>
              <div className="mt-0.5 text-foreground">{artCount}/{estimatedImages}</div>
            </div>
            <div className="rounded-2xl bg-secondary/40 px-3 py-2">
              <div className="text-muted-foreground">Cost</div>
              <div className="mt-0.5 text-foreground">{formatUsd(estimatedCost)}</div>
            </div>
            <div className="rounded-2xl bg-secondary/40 px-3 py-2">
              <div className="text-muted-foreground">TGS</div>
              <div className="mt-0.5 truncate text-foreground">{lastBytes ? `${lastBytes.toLocaleString()} B` : hasPartsSheet ? "parts" : finalAssets.length > 0 ? "ready" : "waiting"}</div>
            </div>
          </div>

          {artResult?.dryRun && (
            <div className="rounded-2xl bg-amber-500/10 px-3 py-2 text-[12px] text-amber-300">
              {artResult.reason || "Recraft API key is not configured"}
            </div>
          )}

          {error && (
            <div className="rounded-2xl bg-destructive/10 px-3 py-2 text-[12px] text-destructive">{error}</div>
          )}

          <div className={`rounded-2xl px-3 py-2 text-[12px] ${loading ? "bg-primary/10 text-primary" : finalAssets.length > 0 ? "bg-emerald-500/10 text-emerald-300" : "bg-secondary/40 text-muted-foreground"}`}>
            {helperText}
          </div>

          {downloadInfo && (
            <a
              href={downloadInfo.url}
              download={downloadInfo.filename}
              className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-300"
            >
              <span className="min-w-0 truncate">ZIP ready: 6 animated .tgs stickers</span>
              <span className="shrink-0 text-emerald-200">Download again</span>
            </a>
          )}

          <div className="grid grid-cols-[1fr_auto] gap-2">
            <button
              type="button"
              onClick={handlePrimaryAction}
              onPointerUp={handlePrimaryPointerUp}
              disabled={loading !== null || !prompt.trim()}
              className="inline-flex min-w-0 items-center justify-center gap-2 rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <MainActionIcon className="h-4 w-4" />}
              <span className="truncate">{mainAction.label}</span>
              {!loading && <ChevronRight className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setRecraftPlan(null);
                setArtResult(null);
                setLastBytes(null);
                setError(null);
                revokeObjectUrl(downloadUrlRef.current);
                downloadUrlRef.current = null;
                setDownloadInfo(null);
              }}
              disabled={loading !== null}
              className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-secondary/30 disabled:opacity-60"
            >
              <RefreshCw className="h-4 w-4 text-foreground" />
            </button>
          </div>

          <div className="rounded-[34px] border border-white/10 bg-white p-3 text-slate-950 shadow-sm">
            <StickerArtwork slot={selectedSlot} asset={selectedAsset} large planned={planned || loading === "art"} loadingArt={loading === "art"} />
            <div className="mt-3 flex items-start justify-between gap-3 px-1 pb-1">
              <div className="min-w-0">
                <div className="truncate text-lg font-semibold leading-tight">{selectedSlot.name}</div>
                <div className="mt-0.5 truncate text-xs text-slate-500">{selectedSlot.detail}</div>
              </div>
              <button
                type="button"
                onClick={() => setReviewOpen(true)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100"
              >
                <Maximize2 className="h-4 w-4 text-slate-700" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {PACK_SLOTS.map((slot) => (
              <StickerCard
                key={slot.id}
                slot={slot}
                asset={previewAssets.get(slot.id) ?? heroAsset}
                selected={slot.id === selectedSlot.id}
                planned={planned || loading === "art"}
                loadingArt={loading === "art"}
                onSelect={() => setSelectedSlotId(slot.id)}
              />
            ))}
          </div>

          {recraftPlan && !error && (
            <details className="rounded-2xl border border-border bg-secondary/30 px-3 py-2 text-[11px] text-muted-foreground">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-foreground">
                <span className="truncate">{recraftPlan.configured ? "Recraft connected" : "Recraft key pending"}</span>
                <Eye className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </summary>
              <div className="mt-2 line-clamp-3 leading-relaxed">
                {(recraftPlan.prompts || []).find((entry) => entry.kind === "parts")?.prompt || preparedPrompt}
              </div>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}
