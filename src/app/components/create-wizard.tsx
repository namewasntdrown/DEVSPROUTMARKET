import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, Check, Loader2, Rocket, Wallet } from "lucide-react";
import { api, type CollectionConfig, type CollectionDetail, type ImportJob, type NftItemDraft, type PublishJob, type SourceAsset } from "../lib/api";
import {
  AllowlistSegmentsEditor,
  CollectionConfigReview,
  CollectionDetailsFields,
  SalePhasesEditor,
  TraitGroupsEditor,
  createInitialCollectionConfig,
} from "./collection-config-editors";
import { UploadDropzone } from "./upload-dropzone";
import { ImportJobStatusCard } from "./import-job-status";

const generateWizardSteps = ["Details", "Assets", "Sale", "Access", "Review", "Publish"];
const uploadWizardSteps = ["Details", "Assets", "Sale", "Access", "Review", "Publish"];

function StepIndicator({ steps, current }: { steps: string[]; current: number }) {
  return (
    <div className="mb-5 grid grid-cols-3 gap-1.5 min-[420px]:grid-cols-6">
      {steps.map((step, index) => (
        <div
          key={step}
          className={`flex min-w-0 items-center justify-center gap-1 rounded-xl px-2 py-2 text-[10px] ${
            index < current ? "bg-emerald-500/20 text-emerald-400" :
            index === current ? "bg-primary/20 text-primary" :
            "bg-secondary text-muted-foreground"
          }`}
        >
          {index < current ? <Check className="h-2.5 w-2.5 shrink-0" /> : <span className="shrink-0">{index + 1}</span>}
          <span className="truncate">{step}</span>
        </div>
      ))}
    </div>
  );
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected error";
}

function getModeTitle(mode: "generate" | "upload") {
  return mode === "generate" ? "Generate TON drop" : "Upload TON drop";
}

function getModeHint(mode: "generate" | "upload") {
  return mode === "generate"
    ? "Import trait layers, tune rarity, set sale phases, and publish a clean mint page."
    : "Upload finished images and metadata, validate the archive, then publish sale settings.";
}

function getImportItemCount(job: ImportJob | null) {
  const rawValue = job?.resultSummary?.itemCount;
  return typeof rawValue === "number" ? rawValue : 0;
}

function getImportManifest(job: ImportJob | null) {
  const manifest = job?.resultSummary?.manifest;
  return manifest && typeof manifest === "object" ? manifest as Record<string, unknown> : null;
}

function getImportSummaryNumber(job: ImportJob | null, key: string) {
  const rawValue = Number(job?.resultSummary?.[key]);
  return Number.isFinite(rawValue) && rawValue > 0 ? Math.floor(rawValue) : 0;
}

function isActivePublishStatus(status: string | null | undefined) {
  return status === "pending" || status === "running";
}

function getImportedTraits(job: ImportJob | null): CollectionConfig["traits"] {
  const rawTraits = job?.resultSummary?.traits;

  if (!Array.isArray(rawTraits)) {
    return [];
  }

  return rawTraits
    .filter((group) => group && typeof group === "object")
    .map((group, groupIndex) => {
      const variants = Array.isArray((group as { variants?: unknown[] }).variants)
        ? (group as { variants: unknown[] }).variants
          .filter((variant) => variant && typeof variant === "object")
          .map((variant, variantIndex) => {
            const typedVariant = variant as Record<string, unknown>;

            return {
              id: String(typedVariant.id ?? `variant-${groupIndex + 1}-${variantIndex + 1}`),
              name: String(typedVariant.name ?? "").trim(),
              value: String(typedVariant.value ?? typedVariant.name ?? "").trim(),
              weight: Math.max(0, Number(typedVariant.weight) || 0),
              imageUrl: typeof typedVariant.imageUrl === "string" ? typedVariant.imageUrl : null,
            };
          })
          .filter((variant) => variant.name)
        : [];
      const typedGroup = group as Record<string, unknown>;

      return {
        id: String(typedGroup.id ?? `trait-${groupIndex + 1}`),
        name: String(typedGroup.name ?? "").trim(),
        required: Boolean(typedGroup.required ?? true),
        variants,
      };
    })
    .filter((group) => group.name && group.variants.length > 0);
}

function CollectionWizard({ mode }: { mode: "generate" | "upload" }) {
  const [step, setStep] = useState(0);
  const [deploying, setDeploying] = useState(false);
  const [deployed, setDeployed] = useState(false);
  const [createdCollection, setCreatedCollection] = useState<CollectionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<CollectionConfig>(() => createInitialCollectionConfig(mode));
  const [sourceAsset, setSourceAsset] = useState<SourceAsset | null>(null);
  const [importJob, setImportJob] = useState<ImportJob | null>(null);
  const [importItems, setImportItems] = useState<NftItemDraft[]>([]);
  const [publishJob, setPublishJob] = useState<PublishJob | null>(null);
  const [uploadingArchive, setUploadingArchive] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const steps = mode === "upload" ? uploadWizardSteps : generateWizardSteps;
  const createBackPath = location.pathname.startsWith("/create/nft/") ? "/create/nft" : "/create";
  const totalAllowlistWallets = useMemo(
    () => draft.allowlistSegments.reduce((sum, segment) => sum + segment.entries.length, 0),
    [draft.allowlistSegments],
  );
  const importItemCount = getImportItemCount(importJob);
  const importCompleted = importJob?.status === "completed";

  useEffect(() => {
    if (!importJob || !["pending", "running"].includes(importJob.status)) {
      return;
    }

    let cancelled = false;
    const timer = window.setInterval(() => {
      void api.getImportJob(importJob.id)
        .then(({ job, items }) => {
          if (cancelled) {
            return;
          }

          setImportJob(job);
          setImportItems(items);
        })
        .catch((requestError) => {
          if (!cancelled) {
            setError(getErrorMessage(requestError));
          }
        });
    }, 1200);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [importJob]);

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
              setDeployed(true);
              setError(null);
            }
          } else if (response.job.status === "failed") {
            if (!cancelled) {
              setError(response.job.error ?? "Publish failed");
            }
          }
        })
        .catch((requestError) => {
          if (!cancelled) {
            setError(getErrorMessage(requestError));
          }
        });
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [createdCollection?.id, publishJob]);

  useEffect(() => {
    if (mode !== "upload" || importJob?.status !== "completed") {
      return;
    }

    const manifest = getImportManifest(importJob);
    const manifestName = typeof manifest?.name === "string" ? manifest.name.trim() : "";
    const manifestSymbol = typeof manifest?.symbol === "string" ? manifest.symbol.trim() : "";
    const manifestDescription = typeof manifest?.description === "string" ? manifest.description.trim() : "";

    setDraft((currentDraft) => ({
      ...currentDraft,
      totalSupply: importItemCount > 0 ? importItemCount : currentDraft.totalSupply,
      name: currentDraft.name.trim() || manifestName || currentDraft.name,
      symbol: currentDraft.symbol.trim() || manifestSymbol || currentDraft.symbol,
      description: currentDraft.description.trim() || manifestDescription || currentDraft.description,
    }));
  }, [importJob, importItemCount, mode]);

  useEffect(() => {
    if (mode !== "generate" || importJob?.status !== "completed") {
      return;
    }

    const manifest = getImportManifest(importJob);
    const manifestName = typeof manifest?.name === "string" ? manifest.name.trim() : "";
    const manifestSymbol = typeof manifest?.symbol === "string" ? manifest.symbol.trim() : "";
    const manifestDescription = typeof manifest?.description === "string" ? manifest.description.trim() : "";
    const importedTraits = getImportedTraits(importJob);
    const maxUniqueCombinations = getImportSummaryNumber(importJob, "maxUniqueCombinations");

    setDraft((currentDraft) => {
      const nextSupply = maxUniqueCombinations > 0
        ? Math.min(currentDraft.totalSupply, maxUniqueCombinations)
        : currentDraft.totalSupply;

      return {
        ...currentDraft,
        totalSupply: nextSupply,
        name: currentDraft.name.trim() || manifestName || currentDraft.name,
        symbol: currentDraft.symbol.trim() || manifestSymbol || currentDraft.symbol,
        description: currentDraft.description.trim() || manifestDescription || currentDraft.description,
        traits: importedTraits.length > 0 ? importedTraits : currentDraft.traits,
      };
    });
  }, [importJob, mode]);

  const handleArchiveUpload = async (file: File) => {
    setUploadingArchive(true);
    setError(null);

    try {
      const normalizedContentType = file.type || "application/zip";
      const presign = await api.createUploadPresign({
        kind: "source_archive",
        fileName: file.name,
        contentType: normalizedContentType,
        sizeBytes: file.size,
        metadata: {
          flow: mode === "generate" ? "generate-wizard" : "upload-wizard",
        },
      });

      setSourceAsset(presign.asset);
      const uploadResponse = await api.uploadToTarget(presign.upload, file);
      const completedAsset = await api.completeUpload(uploadResponse.asset.id);
      setSourceAsset(completedAsset.asset);
      const importResponse = await api.startImportJob(completedAsset.asset.id, mode);
      setImportJob(importResponse.job);
      if (importResponse.job.status === "completed") {
        const snapshot = await api.getImportJob(importResponse.job.id);
        setImportJob(snapshot.job);
        setImportItems(snapshot.items);
      } else {
        setImportItems([]);
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setUploadingArchive(false);
    }
  };

  const handleDeploy = async () => {
    setDeploying(true);
    setError(null);
    setPublishJob(null);
    setDeployed(false);

    try {
      const response = await api.createCollection({
        mode,
        executionMode: "on_chain",
        name: draft.name,
        symbol: draft.symbol,
        description: draft.description,
        priceTon: draft.priceTon,
        totalSupply: draft.totalSupply,
        royaltyPercent: draft.royaltyPercent,
        maxPerWallet: draft.maxPerWallet,
        websiteUrl: draft.websiteUrl,
        telegramUrl: draft.telegramUrl,
        traits: draft.traits,
        allowlistSegments: draft.allowlistSegments,
        salePhases: draft.salePhases,
        sourceImportJobId: importJob?.status === "completed" ? importJob.id : null,
        publishOnCreate: true,
        options: draft.options,
      });

      setCreatedCollection(response.collection);
      setPublishJob(response.job ?? null);
      setDeployed(!response.job || response.job.status === "completed");
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setDeploying(false);
    }
  };

  const canAdvance = (() => {
    if (step === 0) {
      return draft.name.trim().length > 0;
    }

    if (step === 1) {
      return importCompleted;
    }

    return true;
  })();

  return (
    <div className="px-4 pt-3 pb-6">
      <button onClick={() => step === 0 ? navigate(createBackPath) : setStep(step - 1)} className="flex items-center gap-1 text-xs text-muted-foreground active:text-foreground mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> {step === 0 ? "Back" : "Previous"}
      </button>
      <h1 className="text-lg text-foreground mb-1">{getModeTitle(mode)}</h1>
      <p className="text-xs text-muted-foreground mb-4">{getModeHint(mode)}</p>
      <StepIndicator steps={steps} current={step} />

      {step === 0 && <CollectionDetailsFields draft={draft} onChange={setDraft} />}
      {mode === "generate" && step === 1 && (
        <div className="space-y-4">
          <UploadDropzone
            asset={sourceAsset}
            busy={uploadingArchive || ["pending", "running"].includes(importJob?.status ?? "")}
            error={error}
            title="Upload trait ZIP"
            hint="Archive with `layers/<Trait Group>/<Variant>.png`, plus optional `manifest.json` and rarity rules."
            onSelectFile={(file) => {
              void handleArchiveUpload(file);
            }}
          />
          <ImportJobStatusCard job={importJob} items={importItems} />
          <TraitGroupsEditor traits={draft.traits} onChange={(traits) => setDraft({ ...draft, traits })} optional={false} />
        </div>
      )}
      {mode === "upload" && step === 1 && (
        <div className="space-y-4">
          <UploadDropzone
            asset={sourceAsset}
            busy={uploadingArchive || ["pending", "running"].includes(importJob?.status ?? "")}
            error={error}
            title="Upload collection ZIP"
            hint="One archive with `images/*.png|jpg|webp` and `metadata/*.json`, plus optional `manifest.json`."
            onSelectFile={(file) => {
              void handleArchiveUpload(file);
            }}
          />
          <ImportJobStatusCard job={importJob} items={importItems} />
        </div>
      )}
      {step === 2 && (
        <SalePhasesEditor
          phases={draft.salePhases}
          allowlistSegments={draft.allowlistSegments}
          defaultPriceTon={draft.priceTon}
          defaultWalletLimit={draft.maxPerWallet}
          onChange={(salePhases) => setDraft({ ...draft, salePhases })}
        />
      )}
      {step === 3 && (
        <AllowlistSegmentsEditor
          segments={draft.allowlistSegments}
          onChange={(allowlistSegments) => setDraft({ ...draft, allowlistSegments })}
        />
      )}
      {step === 4 && (
        <div className="space-y-4">
          <CollectionConfigReview draft={draft} />
          <div className="bg-card border border-border rounded-2xl p-4">
            <div className="text-xs text-foreground mb-3">Readiness Check</div>
            <div className="grid grid-cols-1 gap-2 text-center min-[360px]:grid-cols-2">
              {[
                { label: "Phases", value: `${draft.salePhases.length}` },
                { label: "Segments", value: `${draft.allowlistSegments.length}` },
                { label: "Allowlist Wallets", value: `${totalAllowlistWallets}` },
                { label: mode === "upload" ? "Imported Items" : "Traits", value: `${mode === "upload" ? importItemCount : draft.traits.length}` },
              ].map((item) => (
                <div key={item.label} className="rounded-xl bg-secondary border border-border p-3">
                  <div className="text-sm text-foreground">{item.value}</div>
                  <div className="text-[10px] text-muted-foreground">{item.label}</div>
                </div>
              ))}
            </div>
          </div>
          {importJob && <ImportJobStatusCard job={importJob} items={importItems} />}
        </div>
      )}

      {step === 5 && (
        <div className="bg-card border border-border rounded-2xl p-4 text-center py-6">
          {deployed ? (
            <>
              <div className="w-14 h-14 rounded-full bg-emerald-500/20 flex items-center justify-center mx-auto mb-3">
                <Check className="w-7 h-7 text-emerald-400" />
              </div>
              <h3 className="text-foreground mb-1">Published</h3>
              <p className="text-xs text-muted-foreground mb-1">Collection config is now live on the mint page.</p>
              {createdCollection?.contractAddress && <p className="twa-text-break mb-4 font-mono text-[10px] text-muted-foreground">{createdCollection.contractAddress}</p>}
	              <div className="flex flex-col gap-2 min-[380px]:flex-row">
	                <Link to={`/collection/${createdCollection?.id ?? ""}`} className="flex-1 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs text-center">View Mint</Link>
	                <Link to="/dashboard" className="flex-1 py-2.5 rounded-xl bg-secondary border border-border text-xs text-foreground text-center">Dashboard</Link>
	              </div>
            </>
          ) : publishJob && isActivePublishStatus(publishJob.status) ? (
            <>
              <Loader2 className="w-10 h-10 text-primary mx-auto mb-3 animate-spin" />
              <h3 className="text-foreground mb-1">Publishing in background</h3>
              <p className="text-xs text-muted-foreground mb-4">Collection is created. Backend is assembling the first live published snapshot.</p>
              <div className="mb-4 rounded-xl bg-secondary p-3 text-left">
                <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                  <span className="text-muted-foreground">Job progress</span>
                  <span className="text-foreground">{publishJob.progress}%</span>
                </div>
                <div className="h-2 rounded-full bg-background/60">
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${publishJob.progress}%` }} />
                </div>
              </div>
              <div className="flex flex-col gap-2 min-[380px]:flex-row">
                <Link to="/dashboard" className="flex-1 py-2.5 rounded-xl bg-secondary border border-border text-xs text-foreground text-center">Open Dashboard</Link>
                <Link to={`/collection/${createdCollection?.id ?? ""}`} className="flex-1 py-2.5 rounded-xl bg-card border border-border text-xs text-foreground text-center">Open Draft</Link>
              </div>
            </>
          ) : (
            <>
              <Rocket className="w-10 h-10 text-primary mx-auto mb-3" />
              <h3 className="text-foreground mb-1">Publish mint page</h3>
              <p className="text-xs text-muted-foreground mb-4">This creates the collection, saves sale settings, enables TonConnect payments, and adds a wallet-based TON NFT collection deploy step in Manage.</p>
              <div className="mb-4 space-y-1.5 rounded-xl bg-secondary p-3 text-xs">
                <div className="flex items-center justify-between gap-3"><span className="min-w-0 text-left text-muted-foreground">Mode</span><span className="shrink-0 text-foreground capitalize">{mode}</span></div>
                <div className="flex items-center justify-between gap-3"><span className="min-w-0 text-left text-muted-foreground">Execution</span><span className="shrink-0 text-foreground">TON payment</span></div>
                <div className="flex items-center justify-between gap-3"><span className="min-w-0 text-left text-muted-foreground">Sale Phases</span><span className="shrink-0 text-foreground">{draft.salePhases.length}</span></div>
                <div className="flex items-center justify-between gap-3"><span className="min-w-0 text-left text-muted-foreground">Allowlist Wallets</span><span className="shrink-0 text-foreground">{totalAllowlistWallets}</span></div>
                {mode === "upload" && <div className="flex items-center justify-between gap-3"><span className="min-w-0 text-left text-muted-foreground">Imported Items</span><span className="shrink-0 text-foreground">{importItemCount}</span></div>}
                {mode === "generate" && importJob && <div className="flex items-center justify-between gap-3"><span className="min-w-0 text-left text-muted-foreground">Preview Set</span><span className="shrink-0 text-foreground">{importItems.length || getImportSummaryNumber(importJob, "previewCount")}</span></div>}
              </div>
	              {error && <p className="twa-text-break mb-3 text-[10px] text-destructive">{error}</p>}
              <button onClick={handleDeploy} disabled={deploying || isActivePublishStatus(publishJob?.status) || !importCompleted} className="w-full py-3 rounded-2xl bg-primary text-primary-foreground text-sm active:bg-primary/80 disabled:opacity-50 flex items-center justify-center gap-2">
                {deploying ? <><Loader2 className="w-4 h-4 animate-spin" /> Publishing...</> : <><Wallet className="w-4 h-4" /> Publish Mint Page</>}
              </button>
            </>
          )}
        </div>
      )}

      {!deployed && step < steps.length - 1 && (
        <button
          onClick={() => setStep(step + 1)}
          disabled={!canAdvance}
          className="w-full mt-4 py-3 rounded-2xl bg-primary text-primary-foreground text-sm active:bg-primary/80 flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          Next <ArrowRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function GenerateWizard() {
  return <CollectionWizard mode="generate" />;
}

export function UploadWizard() {
  return <CollectionWizard mode="upload" />;
}
