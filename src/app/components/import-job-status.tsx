import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { ImageWithFallback } from "./figma/ImageWithFallback";
import type { ImportJob, NftItemDraft } from "../lib/api";

function getSummaryValue(summary: Record<string, unknown>, key: string) {
  const value = summary?.[key];
  return typeof value === "number" ? value : 0;
}

function getSampleItems(summary: Record<string, unknown>) {
  return Array.isArray(summary?.sampleItems)
    ? summary.sampleItems.filter((item) => item && typeof item === "object")
    : [];
}

export function ImportJobStatusCard(props: {
  job: ImportJob | null;
  items: NftItemDraft[];
}) {
  if (!props.job) {
    return null;
  }

  const isCompleted = props.job.status === "completed";
  const isFailed = props.job.status === "failed";
  const sampleItems = getSampleItems(props.job.resultSummary);
  const isGenerate = props.job.mode === "generate";
  const summaryStats = isGenerate
    ? [
        { label: "Groups", value: getSummaryValue(props.job.resultSummary, "groupCount") },
        { label: "Variants", value: getSummaryValue(props.job.resultSummary, "variantCount") },
        { label: "Combos", value: getSummaryValue(props.job.resultSummary, "maxUniqueCombinations") },
        { label: "Preview", value: props.items.length || getSummaryValue(props.job.resultSummary, "previewCount") },
      ]
    : [
        { label: "Items", value: getSummaryValue(props.job.resultSummary, "itemCount") },
        { label: "Images", value: getSummaryValue(props.job.resultSummary, "imageCount") },
        { label: "Metadata", value: getSummaryValue(props.job.resultSummary, "metadataCount") },
        { label: "Preview", value: props.items.length },
      ];

  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-start gap-3">
        <div className={`mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl ${
          isCompleted ? "bg-emerald-500/15 text-emerald-400" :
          isFailed ? "bg-destructive/15 text-destructive" :
          "bg-primary/15 text-primary"
        }`}>
          {isCompleted ? <CheckCircle2 className="h-4 w-4" /> : isFailed ? <AlertTriangle className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm text-foreground">
            {isCompleted
              ? (isGenerate ? "Layers imported" : "Archive imported")
              : isFailed
                ? "Import failed"
                : "Import in progress"}
          </div>
          <div className="twa-text-break text-[11px] text-muted-foreground">
            {isFailed ? (props.job.error ?? "Unexpected import failure") : `${props.job.progress}% complete`}
          </div>
        </div>
      </div>

      <div className="mb-4 h-2 rounded-full bg-secondary">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${props.job.progress}%` }} />
      </div>

      {isCompleted && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 min-[380px]:grid-cols-4">
            {summaryStats.map((item) => (
              <div key={item.label} className="rounded-xl border border-border bg-secondary/50 p-3 text-center">
                <div className="text-sm text-foreground">{item.value}</div>
                <div className="text-[10px] text-muted-foreground">{item.label}</div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="text-[11px] text-muted-foreground">{isGenerate ? "Generated preview set" : "Detected items"}</div>
            <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-3">
              {(props.items.length > 0 ? props.items : sampleItems).slice(0, 6).map((item, index) => {
              const typedItem = item as {
                tokenIndex?: number;
                itemName?: string;
                baseName?: string;
                attributesCount?: number;
                imageUrl?: string | null;
              };

              return (
                <div key={`${typedItem.baseName ?? typedItem.itemName ?? "item"}-${index}`} className="overflow-hidden rounded-xl border border-border bg-secondary/30">
                  <div className="aspect-square overflow-hidden bg-secondary">
                    <ImageWithFallback src={typedItem.imageUrl ?? undefined} alt={typedItem.itemName ?? `Item ${index + 1}`} className="h-full w-full object-cover" />
                  </div>
                  <div className="space-y-0.5 p-2.5 text-xs">
                    <div className="truncate text-foreground">{typedItem.itemName ?? `Item ${index + 1}`}</div>
                    <div className="truncate text-[10px] text-muted-foreground">{typedItem.baseName ?? "metadata"}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {typeof typedItem.attributesCount === "number"
                        ? `${typedItem.attributesCount} attrs`
                        : `${(typedItem as NftItemDraft).attributes?.length ?? 0} attrs`}
                    </div>
                  </div>
                </div>
              );
            })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
