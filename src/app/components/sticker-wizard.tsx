import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, Bot, Check, Loader2, Sparkles, Sticker, Upload } from "lucide-react";
import {
  api,
  type CollectionConfig,
  type CollectionDetail,
  type PublishJob,
  type SourceAsset,
  type StickerTemplate,
} from "../lib/api";
import {
  AllowlistSegmentsEditor,
  CollectionDetailsFields,
  SalePhasesEditor,
  createInitialCollectionConfig,
} from "./collection-config-editors";
import { StickerAssetEditor } from "./sticker-asset-editor";
import { UploadDropzone } from "./upload-dropzone";

const steps = ["Type", "Details", "Source", "Pack Builder", "Phases", "Allowlist", "Review", "Publish"];

const sourceModes = [
  {
    id: "ai_tgs",
    title: "Generate animated TGS stickers (AI)",
    description: "Create compact vector animated stickers through the OpenAI sticker-spec pipeline and save them as Telegram-ready TGS.",
    format: "tgs",
    icon: Sparkles,
  },
  {
    id: "upload_ready",
    title: "Upload ready TGS / WEBM stickers",
    description: "Upload a ZIP with ready sticker files and optional manifest, then validate and attach it to a sticker pack template.",
    format: "mixed",
    icon: Upload,
  },
  {
    id: "lottie_manual",
    title: "Upload Lottie / TGS templates manually",
    description: "Upload `.json` or `.tgs` files one by one, validate them and keep the final `.tgs` output for publish.",
    format: "tgs",
    icon: Sticker,
  },
] as const;

type SourceModeId = typeof sourceModes[number]["id"];

const TGS_ACTIONS = ["wave", "bounce", "laugh", "thumbs_up", "angry_puff", "heart_hug", "sleepy_hug", "idle"] as const;
const TGS_MOODS = ["happy", "laughing", "angry", "love", "sleepy", "surprised", "sad"] as const;
const TGS_COUNT_OPTIONS = [1, 3, 6] as const;

function StepIndicator(props: { current: number }) {
  return (
    <div className="scrollbar-hide -mx-1 mb-5 flex items-center gap-1 overflow-x-auto px-1 pb-1">
      {steps.map((step, index) => (
        <div key={step} className="flex shrink-0 items-center gap-1">
          <div className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] whitespace-nowrap ${
            index < props.current ? "bg-emerald-500/20 text-emerald-400" :
            index === props.current ? "bg-primary/20 text-primary" :
            "bg-secondary text-muted-foreground"
          }`}>
            {index < props.current ? <Check className="w-2.5 h-2.5" /> : <span>{index + 1}</span>}
            {step}
          </div>
          {index < steps.length - 1 && <div className="w-3 h-px bg-border" />}
        </div>
      ))}
    </div>
  );
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected error";
}

function isActivePublishStatus(status: string | null | undefined) {
  return status === "pending" || status === "running";
}

function toValidationMessages(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") {
    return [];
  }

  if (Array.isArray((payload as { errors?: unknown[] }).errors)) {
    return (payload as { errors: unknown[] }).errors.map((item) => String(item ?? "").trim()).filter(Boolean);
  }

  return [];
}

export function StickerWizardPage() {
  const [step, setStep] = useState(0);
  const [sourceMode, setSourceMode] = useState<SourceModeId>("ai_tgs");
  const [draft, setDraft] = useState<CollectionConfig>(() => ({
    ...createInitialCollectionConfig("upload"),
    name: "",
    symbol: "STKR",
    description: "",
    priceTon: 2,
    totalSupply: 500,
    maxPerWallet: 2,
  }));
  const [template, setTemplate] = useState<StickerTemplate | null>(null);
  const [sourceAsset, setSourceAsset] = useState<SourceAsset | null>(null);
  const [sourceValidation, setSourceValidation] = useState<Record<string, unknown> | null>(null);
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [publishingTemplate, setPublishingTemplate] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [publishJob, setPublishJob] = useState<PublishJob | null>(null);
  const [createdCollection, setCreatedCollection] = useState<CollectionDetail | null>(null);
  const [ownershipConfirmed, setOwnershipConfirmed] = useState(false);
  const [packModeEnabled, setPackModeEnabled] = useState(true);
  const [prompt, setPrompt] = useState("happy mint cat");
  const [tgsAction, setTgsAction] = useState<(typeof TGS_ACTIONS)[number]>("idle");
  const [tgsMood, setTgsMood] = useState<(typeof TGS_MOODS)[number]>("happy");
  const [generationCount, setGenerationCount] = useState<(typeof TGS_COUNT_OPTIONS)[number]>(1);
  const [packTitle, setPackTitle] = useState("");
  const [packFormat, setPackFormat] = useState<string>("tgs");
  const [error, setError] = useState<string | null>(null);
  const manualUploadRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!draft.name.trim() && packTitle.trim()) {
      return;
    }

    if (!packTitle.trim() && draft.name.trim()) {
      setPackTitle(draft.name);
    }
  }, [draft.name, packTitle]);

  useEffect(() => {
    const mode = sourceModes.find((item) => item.id === sourceMode);

    if (mode) {
      setPackFormat(mode.format);
    }
  }, [sourceMode]);

  useEffect(() => {
    if (!publishJob || !isActivePublishStatus(publishJob.status)) {
      return;
    }

    let cancelled = false;
    const timer = window.setInterval(() => {
      void api.getPublishJob(publishJob.id)
        .then(async (response) => {
          if (cancelled) {
            return;
          }

          setPublishJob(response.job);

          if (response.job.status === "completed") {
            const collectionId = createdCollection?.id ?? response.collection?.id;

            if (collectionId) {
              const refreshed = await api.getCollection(collectionId, { forceRefresh: true });

              if (!cancelled) {
                setCreatedCollection(refreshed.collection);
              }
            }

            if (!cancelled) {
              setError(null);
              setDeploying(false);
            }
          } else if (response.job.status === "failed" && !cancelled) {
            setError(response.job.error ?? "Publish failed");
            setDeploying(false);
          }
        })
        .catch((requestError) => {
          if (!cancelled) {
            setError(getErrorMessage(requestError));
            setDeploying(false);
          }
        });
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [createdCollection?.id, publishJob]);

  const validationMessages = useMemo(() => toValidationMessages(sourceValidation), [sourceValidation]);
  const invalidAssets = (template?.assets ?? []).filter((asset) => asset.validationStatus !== "valid").length;
  const canAdvance = (() => {
    if (step === 0) {
      return Boolean(sourceMode);
    }

    if (step === 1) {
      return draft.name.trim().length > 0 && ownershipConfirmed;
    }

    if (step === 2) {
      return (template?.assets.length ?? 0) > 0;
    }

    if (step === 3) {
      return (template?.assets.length ?? 0) > 0;
    }

    return true;
  })();

  const uploadFile = async (file: File, kind: "source_archive" | "image" | "other") => {
    const presign = await api.createUploadPresign({
      kind,
      fileName: file.name,
      contentType: file.type || "application/octet-stream",
      sizeBytes: file.size,
      metadata: {
        flow: "sticker-wizard",
        sourceMode,
      },
    });

    setSourceAsset(presign.asset);
    const uploaded = await api.uploadToTarget(presign.upload, file);
    const completed = await api.completeUpload(uploaded.asset.id);
    return completed.asset;
  };

  const ensureTemplate = async (formatOverride?: string) => {
    if (template) {
      const refreshed = await api.updateStickerTemplate(template.id, {
        title: packTitle.trim() || draft.name.trim() || template.title,
        description: draft.description,
        format: formatOverride ?? packFormat,
      });
      setTemplate(refreshed.template);
      return refreshed.template;
    }

    const created = await api.createStickerTemplate({
      title: packTitle.trim() || draft.name.trim() || "Untitled Sticker Pack",
      description: draft.description,
      format: formatOverride ?? packFormat,
    });
    setTemplate(created.template);
    return created.template;
  };

  const handleZipUpload = async (file: File) => {
    setUploading(true);
    setError(null);

    try {
      const uploaded = await uploadFile(file, "source_archive");
      const validation = await api.validateStickerSource({ sourceAssetId: uploaded.id });
      setSourceValidation(validation);
      const ensuredTemplate = await ensureTemplate(String((validation as { format?: string }).format ?? packFormat));
      const response = await api.attachStickerTemplateAssets(ensuredTemplate.id, {
        sourceAssetId: uploaded.id,
        replaceExisting: true,
      });
      setTemplate(response.template);
      if (response.template.assets.length > 0) {
        setStep(3);
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setUploading(false);
    }
  };

  const handleManualFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) {
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const ensuredTemplate = await ensureTemplate(sourceMode === "lottie_manual" ? "tgs" : packFormat);

      for (const file of Array.from(files)) {
        const uploaded = await uploadFile(file, "other");
        const validation = await api.validateStickerSource({ sourceAssetId: uploaded.id, emojiList: [] });
        setSourceValidation(validation);
        const response = await api.attachStickerTemplateAssets(ensuredTemplate.id, {
          sourceAssetId: uploaded.id,
        });
        setTemplate(response.template);
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setUploading(false);
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);

    try {
      const ensuredTemplate = await ensureTemplate("tgs");
      const response = await api.generateStickerTemplateTgs({
        templateId: ensuredTemplate.id,
        prompt: prompt.trim().slice(0, 240),
        action: generationCount === 1 ? tgsAction : undefined,
        mood: generationCount === 1 ? tgsMood : undefined,
        count: generationCount,
      });
      setTemplate(response.template);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setGenerating(false);
    }
  };

  const handlePublish = async () => {
    setPublishingTemplate(true);
    setDeploying(true);
    setError(null);
    setPublishJob(null);

    try {
      const ensuredTemplate = await ensureTemplate(packFormat);
      const publishedTemplate = ensuredTemplate.status === "published" || ensuredTemplate.status === "ready"
        ? ensuredTemplate
        : (await api.publishStickerTemplate(ensuredTemplate.id)).template;
      setTemplate(publishedTemplate);

      const response = await api.createCollection({
        mode: "upload",
        kind: "sticker_pack",
        executionMode: "simulation",
        name: draft.name,
        symbol: draft.symbol,
        description: draft.description,
        priceTon: draft.priceTon,
        totalSupply: draft.totalSupply,
        royaltyPercent: draft.royaltyPercent,
        maxPerWallet: draft.maxPerWallet,
        websiteUrl: draft.websiteUrl,
        telegramUrl: draft.telegramUrl,
        traits: [],
        allowlistSegments: draft.allowlistSegments,
        salePhases: draft.salePhases,
        stickerTemplateId: publishedTemplate.id,
        publishOnCreate: true,
        options: {
          ...draft.options,
          galleryMint: true,
        },
      });

      setCreatedCollection(response.collection);
      setPublishJob(response.job ?? null);

      if (!response.job || response.job.status === "completed") {
        setDeploying(false);
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      setDeploying(false);
    } finally {
      setPublishingTemplate(false);
    }
  };

  if (createdCollection && (!publishJob || publishJob.status === "completed")) {
    return (
      <div className="px-4 pt-4 pb-6">
        <button onClick={() => navigate("/create")} className="flex items-center gap-1 text-xs text-muted-foreground active:text-foreground mb-4">
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
        <div className="rounded-3xl border border-border bg-card p-5">
          <div className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] text-primary mb-3">
            <Sticker className="w-3 h-3" /> Sticker drop published
          </div>
          <h1 className="text-lg text-foreground mb-1">{createdCollection.name}</h1>
          <p className="text-xs text-muted-foreground mb-4">The sticker collection was published through the existing collection flow. Execution mode stays in simulation until a real on-chain pipeline is connected.</p>
          <div className="grid gap-2 min-[380px]:grid-cols-2">
            <button onClick={() => navigate(`/collection/${createdCollection.id}`)} className="rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground">
              Open Collection
            </button>
            <button onClick={() => navigate(`/manage/${createdCollection.id}`)} className="rounded-2xl border border-border px-4 py-3 text-sm text-foreground">
              Open Manage
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 pt-3 pb-6">
      <input
        ref={manualUploadRef}
        type="file"
        multiple
        accept={sourceMode === "lottie_manual" ? ".json,.tgs,application/json,application/gzip" : ".webm,.tgs,.zip,video/webm,application/gzip,application/zip,application/x-zip-compressed"}
        className="hidden"
        onChange={(event) => {
          void handleManualFiles(event.target.files);
          event.currentTarget.value = "";
        }}
      />

      <button onClick={() => step === 0 ? navigate("/create") : setStep(step - 1)} className="flex items-center gap-1 text-xs text-muted-foreground active:text-foreground mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> {step === 0 ? "Back" : "Previous"}
      </button>

      <h1 className="text-lg text-foreground mb-1">Create Stickers</h1>
      <p className="text-xs text-muted-foreground mb-4">Build Telegram-ready sticker pack drops on top of the existing OnMint create/manage flow. Telegram pack claim stays compatible with future wallet ownership checks.</p>
      <StepIndicator current={step} />

      {step === 0 && (
        <div className="space-y-3">
          {sourceModes.map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setSourceMode(mode.id)}
              className={`w-full rounded-2xl border p-4 text-left ${sourceMode === mode.id ? "border-primary bg-primary/5" : "border-border bg-card"}`}
            >
              <div className="flex items-start gap-3">
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${sourceMode === mode.id ? "bg-primary/15 text-primary" : "bg-secondary text-muted-foreground"}`}>
                  <mode.icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm text-foreground mb-1">{mode.title}</div>
                  <div className="text-[11px] text-muted-foreground">{mode.description}</div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <CollectionDetailsFields draft={draft} onChange={setDraft} />
          <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
            <div>
              <div className="text-sm text-foreground">Sticker pack settings</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">One NFT gives claim access to one Telegram sticker pack copy. The Telegram pack itself is created per buyer through the bot.</div>
            </div>
            <div className="grid gap-3 min-[380px]:grid-cols-2">
              <input
                value={packTitle}
                onChange={(event) => setPackTitle(event.target.value)}
                placeholder="Sticker pack title"
                className="w-full rounded-xl border border-border bg-input-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary"
              />
              <div className="rounded-xl border border-border bg-secondary px-3.5 py-2.5 text-sm text-foreground">
                Format: {packFormat.toUpperCase()}
              </div>
            </div>
            <label className="flex items-center gap-2 rounded-xl bg-secondary px-3 py-3 text-xs text-foreground">
              <input type="checkbox" checked={packModeEnabled} onChange={(event) => setPackModeEnabled(event.target.checked)} className="accent-primary" />
              One NFT gives claim to one Telegram sticker pack copy
            </label>
            <label className="flex items-start gap-2 rounded-xl bg-secondary px-3 py-3 text-xs text-foreground">
              <input type="checkbox" checked={ownershipConfirmed} onChange={(event) => setOwnershipConfirmed(event.target.checked)} className="accent-primary mt-0.5" />
              <span>I confirm I own the uploaded or generated sticker assets and understand OnMint does not guarantee official Telegram or Getgems placement.</span>
            </label>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          {sourceMode === "ai_tgs" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
                <div>
                  <div className="text-sm text-foreground mb-1">AI TGS prompt</div>
                  <textarea
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value.slice(0, 240))}
                    rows={2}
                    maxLength={240}
                    placeholder="happy mint cat"
                    className="w-full rounded-xl border border-border bg-input-background px-3 py-2 text-sm text-foreground resize-none focus:outline-none focus:border-primary"
                  />
                  <div className="mt-1 text-right text-[10px] text-muted-foreground">{prompt.length}/240</div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {TGS_COUNT_OPTIONS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setGenerationCount(count)}
                      className={`rounded-xl border px-3 py-2 text-sm ${generationCount === count ? "border-primary bg-primary/10 text-primary" : "border-border bg-input-background text-foreground"}`}
                    >
                      {count} {count === 1 ? "sticker" : "stickers"}
                    </button>
                  ))}
                </div>

                {generationCount === 1 ? (
                  <div className="grid gap-3 min-[380px]:grid-cols-2">
                    <select value={tgsAction} onChange={(event) => setTgsAction(event.target.value as (typeof TGS_ACTIONS)[number])} className="w-full rounded-xl border border-border bg-input-background px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary">
                      {TGS_ACTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
                    </select>
                    <select value={tgsMood} onChange={(event) => setTgsMood(event.target.value as (typeof TGS_MOODS)[number])} className="w-full rounded-xl border border-border bg-input-background px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary">
                      {TGS_MOODS.map((item) => <option key={item} value={item}>{item}</option>)}
                    </select>
                  </div>
                ) : (
                  <div className="rounded-xl bg-secondary px-3 py-2 text-[11px] text-muted-foreground">
                    Pack of {generationCount}: actions are picked automatically (wave, laugh, thumbs_up, angry, love, sleepy).
                  </div>
                )}

                <button onClick={() => void handleGenerate()} disabled={generating || uploading} className="w-full rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground disabled:opacity-60 inline-flex items-center justify-center gap-2">
                  {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {generating ? "Generating TGS..." : generationCount === 1 ? "Generate test sticker" : "Generate TGS pack"}
                </button>
              </div>
            </div>
          )}

          {sourceMode === "upload_ready" && (
            <UploadDropzone
              asset={sourceAsset}
              busy={uploading}
              title="Upload sticker ZIP"
              hint="Use `/stickers/*.webm|.tgs`, optional `/previews`, and `manifest.json`. The backend validates and attaches the parsed assets."
              buttonLabel="Choose ZIP"
              onSelectFile={(file) => {
                void handleZipUpload(file);
              }}
            />
          )}

          {sourceMode === "lottie_manual" && (
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-sm text-foreground mb-1">Manual Lottie / TGS upload</div>
              <div className="text-[11px] text-muted-foreground mb-4">Upload final `.tgs` or source `.json` files. JSON files are validated and compressed into final `.tgs` server-side.</div>
              <button type="button" onClick={() => manualUploadRef.current?.click()} disabled={uploading} className="w-full rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground disabled:opacity-60">
                {uploading ? "Uploading..." : "Choose .json / .tgs files"}
              </button>
            </div>
          )}

          {sourceMode !== "upload_ready" && (
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-sm text-foreground mb-1">Additional assets</div>
              <div className="text-[11px] text-muted-foreground mb-3">For ready WEBM or TGS files outside a ZIP, upload them one by one here.</div>
              <button type="button" onClick={() => manualUploadRef.current?.click()} disabled={uploading} className="rounded-2xl border border-border px-4 py-3 text-sm text-foreground disabled:opacity-60">
                Add sticker files
              </button>
            </div>
          )}

          {sourceValidation && (
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-sm text-foreground mb-2">Validation snapshot</div>
              {validationMessages.length > 0 ? (
                <div className="space-y-1">
                  {validationMessages.map((message) => (
                    <div key={message} className="text-[11px] text-destructive">{message}</div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-muted-foreground">Validation passed or returned non-blocking metadata.</div>
              )}
            </div>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-sm text-foreground mb-1">Pack builder</div>
            <div className="text-[11px] text-muted-foreground">Assign emoji, pick the hero sticker and reorder the pack before publish. Every sticker needs at least one emoji to validate cleanly.</div>
          </div>
          <StickerAssetEditor
            template={template}
            onTemplateChange={setTemplate}
            onError={setError}
            emptyLabel="Generate or upload sticker assets first."
          />
        </div>
      )}

      {step === 4 && (
        <SalePhasesEditor
          phases={draft.salePhases}
          allowlistSegments={draft.allowlistSegments}
          defaultPriceTon={draft.priceTon}
          defaultWalletLimit={draft.maxPerWallet}
          onChange={(salePhases) => setDraft({ ...draft, salePhases })}
        />
      )}

      {step === 5 && (
        <AllowlistSegmentsEditor
          segments={draft.allowlistSegments}
          onChange={(allowlistSegments) => setDraft({ ...draft, allowlistSegments })}
        />
      )}

      {step === 6 && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-sm text-foreground mb-2">Review</div>
            <div className="space-y-2 text-[11px] text-muted-foreground">
              <div>Name: <span className="text-foreground">{draft.name || "Untitled sticker drop"}</span></div>
              <div>Sticker pack title: <span className="text-foreground">{packTitle || draft.name || "Untitled pack"}</span></div>
              <div>Format: <span className="text-foreground">{packFormat.toUpperCase()}</span></div>
              <div>Sticker count: <span className="text-foreground">{template?.assets.length ?? 0}</span></div>
              <div className="flex items-center justify-between gap-2">
                <span>Invalid assets: <span className={invalidAssets > 0 ? "text-destructive" : "text-foreground"}>{invalidAssets}</span></span>
                {invalidAssets > 0 && (
                  <button type="button" onClick={() => setStep(3)} className="rounded-full border border-destructive/50 px-2 py-0.5 text-[10px] text-destructive">
                    Fix assets
                  </button>
                )}
              </div>
              <div>Claim behavior: <span className="text-foreground">After mint, buyers can claim a Telegram sticker pack copy through OnMint Bot.</span></div>
              <div>Execution mode: <span className="text-foreground">Simulation publish. On-chain deploy is not connected yet.</span></div>
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 text-[11px] text-muted-foreground">
            <div className="text-foreground mb-1">Warnings</div>
            This does not guarantee Getgems sticker category placement. Packs created through the bot are owned by the buyer in Telegram, but the product should not be described as an official Telegram sticker launchpad integration.
          </div>
        </div>
      )}

      {step === 7 && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] text-primary mb-3">
              <Bot className="w-3 h-3" /> Publish sticker drop
            </div>
            <div className="text-sm text-foreground mb-1">Simulation publish</div>
            <div className="text-[11px] text-muted-foreground mb-4">The current app still uses simulation ownership. Sticker claim architecture is ready for a future on-chain ownership check, but this publish step does not fake a production TON deploy.</div>
            <button onClick={() => void handlePublish()} disabled={publishingTemplate || deploying || invalidAssets > 0 || !template} className="w-full rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground disabled:opacity-60 inline-flex items-center justify-center gap-2">
              {(publishingTemplate || deploying) ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
              {(publishingTemplate || deploying) ? "Publishing..." : "Publish Sticker Drop"}
            </button>
          </div>

          {publishJob && (
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-3 mb-2">
                <div className="text-sm text-foreground">Publish job</div>
                <div className="text-[10px] text-muted-foreground">{publishJob.progress}%</div>
              </div>
              <div className="h-2 rounded-full bg-secondary mb-2">
                <div className="h-full rounded-full bg-primary" style={{ width: `${publishJob.progress}%` }} />
              </div>
              <div className="text-[11px] text-muted-foreground">{publishJob.status}</div>
              {publishJob.error && <div className="text-[11px] text-destructive mt-2">{publishJob.error}</div>}
            </div>
          )}
        </div>
      )}

      {error && <p className="twa-text-break mt-4 text-[10px] text-destructive">{error}</p>}

      <div className="mt-5 flex items-center justify-between gap-3">
        <button onClick={() => step === 0 ? navigate("/create") : setStep(step - 1)} className="rounded-2xl border border-border px-4 py-3 text-sm text-foreground">
          {step === 0 ? "Cancel" : "Back"}
        </button>
        {step < steps.length - 1 && (
          <button onClick={() => setStep(step + 1)} disabled={!canAdvance} className="rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground disabled:opacity-60 inline-flex items-center gap-2">
            Continue <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
