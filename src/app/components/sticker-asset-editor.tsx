import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, ImageIcon, Loader2, Star } from "lucide-react";
import { api, type StickerTemplate } from "../lib/api";

function parseCsvList(value: string) {
  return value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

type StickerDraftState = Record<string, { title: string; emoji: string; keywords: string }>;

function buildDraftState(template: StickerTemplate | null): StickerDraftState {
  return Object.fromEntries(
    (template?.assets ?? []).map((asset) => [
      asset.id,
      {
        title: asset.title ?? "",
        emoji: asset.emojiList.join(" "),
        keywords: asset.keywords.join(", "),
      },
    ]),
  );
}

export function StickerAssetEditor(props: {
  template: StickerTemplate | null;
  onTemplateChange: (template: StickerTemplate) => void;
  emptyLabel?: string;
  onError?: (message: string | null) => void;
}) {
  const { template, onTemplateChange, emptyLabel = "No sticker assets yet.", onError } = props;
  const [drafts, setDrafts] = useState<StickerDraftState>(() => buildDraftState(template));
  const [busyAssetId, setBusyAssetId] = useState<string | null>(null);

  useEffect(() => {
    setDrafts(buildDraftState(template));
  }, [template]);

  if (!template || template.assets.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-5 text-center">
        <div className="text-sm text-foreground mb-1">No sticker assets</div>
        <div className="text-xs text-muted-foreground">{emptyLabel}</div>
      </div>
    );
  }

  const updateDraft = (assetId: string, key: "title" | "emoji" | "keywords", value: string) => {
    setDrafts((current) => ({
      ...current,
      [assetId]: {
        ...(current[assetId] ?? { title: "", emoji: "", keywords: "" }),
        [key]: value,
      },
    }));
  };

  const saveAsset = async (assetId: string) => {
    const draft = drafts[assetId];

    if (!draft) {
      return;
    }

    setBusyAssetId(assetId);
    onError?.(null);

    try {
      const response = await api.updateStickerAsset(assetId, {
        title: draft.title.trim() || undefined,
        emojiList: parseCsvList(draft.emoji),
        keywords: parseCsvList(draft.keywords),
      });
      onTemplateChange(response.template);
    } catch (error) {
      onError?.(error instanceof Error ? error.message : "Failed to update sticker asset");
    } finally {
      setBusyAssetId(null);
    }
  };

  const selectHero = async (assetId: string) => {
    if (!template) {
      return;
    }

    setBusyAssetId(assetId);
    onError?.(null);

    try {
      const response = await api.updateStickerTemplate(template.id, {
        heroStickerAssetId: assetId,
      });
      onTemplateChange(response.template);
    } catch (error) {
      onError?.(error instanceof Error ? error.message : "Failed to set hero sticker");
    } finally {
      setBusyAssetId(null);
    }
  };

  const moveAsset = async (assetId: string, direction: -1 | 1) => {
    if (!template) {
      return;
    }

    const currentIndex = template.assets.findIndex((asset) => asset.id === assetId);

    if (currentIndex < 0) {
      return;
    }

    const nextIndex = currentIndex + direction;

    if (nextIndex < 0 || nextIndex >= template.assets.length) {
      return;
    }

    const reordered = [...template.assets];
    const [moved] = reordered.splice(currentIndex, 1);
    reordered.splice(nextIndex, 0, moved);

    setBusyAssetId(assetId);
    onError?.(null);

    try {
      const response = await api.reorderStickerTemplateAssets(template.id, reordered.map((asset) => asset.id));
      onTemplateChange(response.template);
    } catch (error) {
      onError?.(error instanceof Error ? error.message : "Failed to reorder sticker assets");
    } finally {
      setBusyAssetId(null);
    }
  };

  return (
    <div className="space-y-3">
      {template.assets.map((asset, index) => {
        const draft = drafts[asset.id] ?? { title: asset.title ?? "", emoji: asset.emojiList.join(" "), keywords: asset.keywords.join(", ") };
        const isBusy = busyAssetId === asset.id;
        const isHero = template.heroStickerAssetId === asset.id;
        const previewUrl = asset.previewUrl ?? null;

        return (
          <div key={asset.id} className={`rounded-2xl border bg-card p-3 ${isHero ? "border-primary/60 ring-1 ring-primary/30" : "border-border"}`}>
            <div className="flex gap-3">
              <div className="w-20 shrink-0">
                <div className="aspect-square overflow-hidden rounded-2xl bg-secondary flex items-center justify-center">
                  {previewUrl ? (
                    <img src={previewUrl} alt={asset.title ?? `Sticker ${index + 1}`} className="h-full w-full object-cover" />
                  ) : (
                    <div className="text-center text-[10px] text-muted-foreground">
                      <ImageIcon className="w-4 h-4 mx-auto mb-1" />
                      {asset.format.toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="mt-2 flex items-center justify-center gap-1 text-[10px]">
                  <span className={`rounded-full px-2 py-0.5 ${asset.validationStatus === "valid" ? "bg-emerald-500/15 text-emerald-400" : asset.validationStatus === "invalid" ? "bg-destructive/15 text-destructive" : "bg-secondary text-muted-foreground"}`}>
                    {asset.validationStatus}
                  </span>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void selectHero(asset.id)}
                    disabled={isBusy}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] ${isHero ? "bg-primary/15 text-primary" : "bg-secondary text-muted-foreground"}`}
                  >
                    <Star className="w-3 h-3" /> {isHero ? "Hero sticker" : "Set hero"}
                  </button>
                  <span className="rounded-full bg-secondary px-2 py-1 text-[10px] text-muted-foreground">{asset.format.toUpperCase()}</span>
                  <span className="rounded-full bg-secondary px-2 py-1 text-[10px] text-muted-foreground">#{index + 1}</span>
                </div>

                <input
                  value={draft.title}
                  onChange={(event) => updateDraft(asset.id, "title", event.target.value)}
                  placeholder="Sticker title"
                  className="w-full rounded-xl border border-border bg-input-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary"
                />
                <input
                  value={draft.emoji}
                  onChange={(event) => updateDraft(asset.id, "emoji", event.target.value)}
                  placeholder="Emoji list, e.g. 😂 😭"
                  className="w-full rounded-xl border border-border bg-input-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary"
                />
                <input
                  value={draft.keywords}
                  onChange={(event) => updateDraft(asset.id, "keywords", event.target.value)}
                  placeholder="Keywords, comma separated"
                  className="w-full rounded-xl border border-border bg-input-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary"
                />

                {asset.validationErrors.length > 0 && (
                  <div className="rounded-xl bg-destructive/10 p-2 text-[10px] text-destructive">
                    {asset.validationErrors.join(" ")}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void moveAsset(asset.id, -1)}
                    disabled={isBusy || index === 0}
                    className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs text-foreground disabled:opacity-50"
                  >
                    {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowUp className="w-3.5 h-3.5" />} Up
                  </button>
                  <button
                    type="button"
                    onClick={() => void moveAsset(asset.id, 1)}
                    disabled={isBusy || index === template.assets.length - 1}
                    className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs text-foreground disabled:opacity-50"
                  >
                    {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowDown className="w-3.5 h-3.5" />} Down
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveAsset(asset.id)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-xs text-primary-foreground disabled:opacity-50"
                  >
                    {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    Save
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
