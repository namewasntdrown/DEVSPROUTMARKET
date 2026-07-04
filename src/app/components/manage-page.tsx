import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useIsConnectionRestored, useTonConnectUI, useTonWallet } from "@tonconnect/ui-react";
import {
  ArrowLeft, BarChart3, CheckCircle2, Code, Copy, DollarSign, ExternalLink, Layers3, Link2, Loader2, Rocket, Settings, Shield, Sparkles, Users,
} from "lucide-react";
import { ImageWithFallback } from "./figma/ImageWithFallback";
import { api, type CollectionConfig, type ManageCollection } from "../lib/api";
import {
  AllowlistSegmentsEditor,
  CollectionConfigReview,
  CollectionDetailsFields,
  SalePhasesEditor,
  TraitGroupsEditor,
} from "./collection-config-editors";
import { StickerAssetEditor } from "./sticker-asset-editor";

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected error";
}

function getActivePhaseName(collection: ManageCollection) {
  return collection.salePhases.find((phase) => phase.status === "Active")?.name
    ?? collection.salePhases.find((phase) => phase.status === "Upcoming")?.name
    ?? (collection.status === "Closed" ? "Mint Closed" : "Draft");
}

function getStatusBadgeClass(status: string) {
  if (status === "Live") {
    return "bg-emerald-500/20 text-emerald-400";
  }

  if (status === "Upcoming") {
    return "bg-amber-500/20 text-amber-400";
  }

  if (status === "Sold Out") {
    return "bg-red-500/20 text-red-400";
  }

  return "bg-muted text-muted-foreground";
}

function hasUnsavedChanges(currentDraft: CollectionConfig | null, collection: ManageCollection | null) {
  if (!currentDraft || !collection) {
    return false;
  }

  return JSON.stringify({ ...currentDraft, updatedAt: null }) !== JSON.stringify({ ...collection.draftConfig, updatedAt: null });
}

function isActivePublishStatus(status: string | null | undefined) {
  return status === "pending" || status === "running";
}

function getMenuItems(collection: ManageCollection) {
  if (collection.kind === "sticker_pack") {
    return [
      { id: "overview", label: "Overview", icon: BarChart3 },
      { id: "stickers", label: "Stickers", icon: Layers3 },
      { id: "details", label: "Details", icon: Settings },
      { id: "phases", label: "Sale Phases", icon: Users },
      { id: "allowlist", label: "Allowlist", icon: Shield },
      { id: "claims", label: "Claims", icon: Sparkles },
      { id: "analytics", label: "Analytics", icon: BarChart3 },
      { id: "links", label: "Links & Share", icon: Link2 },
      { id: "payouts", label: "Payouts", icon: DollarSign },
    ] as const;
  }

  if (collection.kind === "sbt") {
    return [
      { id: "overview", label: "Overview", icon: BarChart3 },
      { id: "details", label: "Details", icon: Settings },
      { id: "phases", label: "Sale Phases", icon: Users },
      { id: "allowlist", label: "Allowlist", icon: Shield },
      { id: "analytics", label: "Analytics", icon: BarChart3 },
      { id: "links", label: "Links & Share", icon: Link2 },
      { id: "payouts", label: "Payouts", icon: DollarSign },
    ] as const;
  }

  return [
    { id: "overview", label: "Overview", icon: BarChart3 },
    { id: "assets", label: "Assets", icon: Layers3 },
    { id: "details", label: "Details", icon: Settings },
    { id: "traits", label: "Traits", icon: Sparkles },
    { id: "phases", label: "Sale Phases", icon: Users },
    { id: "allowlist", label: "Allowlist", icon: Shield },
    { id: "analytics", label: "Analytics", icon: BarChart3 },
    { id: "links", label: "Links & Share", icon: Link2 },
    { id: "embed", label: "Embed Widget", icon: Code },
    { id: "payouts", label: "Payouts", icon: DollarSign },
  ] as const;
}

export function ManagePage() {
  const [tab, setTab] = useState<string | null>(null);
  const [collection, setCollection] = useState<ManageCollection | null>(null);
  const [draft, setDraft] = useState<CollectionConfig | null>(null);
  const [publishJob, setPublishJob] = useState<ManageCollection["activePublishJob"]>(null);
  const [loading, setLoading] = useState(true);
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deployingContract, setDeployingContract] = useState(false);
  const [contractDeployMessage, setContractDeployMessage] = useState<string | null>(null);
  const [fulfillingItem, setFulfillingItem] = useState(false);
  const [fulfillmentMessage, setFulfillmentMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tonConnectUI] = useTonConnectUI();
  const tonWallet = useTonWallet();
  const isTonConnectionRestored = useIsConnectionRestored();
  const navigate = useNavigate();
  const { id = "1" } = useParams();

  useEffect(() => {
    let cancelled = false;

    setLoading(true);
    api.getManageCollection(id)
      .then(({ collection: nextCollection }) => {
        if (!cancelled) {
          setCollection(nextCollection);
          setDraft(nextCollection.draftConfig);
          setPublishJob(nextCollection.activePublishJob ?? null);
          setError(null);
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          setError(getErrorMessage(requestError));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!publishJob || !isActivePublishStatus(publishJob.status)) {
      return;
    }

    let cancelled = false;
    const timer = window.setInterval(() => {
      void api.getPublishJob(publishJob.id)
        .then((response) => {
          if (cancelled) {
            return;
          }

          setPublishJob(response.job);

          if (response.collection) {
            setCollection(response.collection);
            setDraft(response.collection.draftConfig);
          }

          if (!isActivePublishStatus(response.job.status)) {
            if (response.job.status === "completed" && response.collection) {
              setError(null);
            } else if (response.job.status === "failed") {
              setError(response.job.error ?? "Publish failed");
            }

            setPublishing(false);
          }
        })
        .catch((requestError) => {
          if (!cancelled) {
            setError(getErrorMessage(requestError));
            setPublishing(false);
          }
        });
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [publishJob]);

  const publishInFlight = isActivePublishStatus(publishJob?.status);
  const dirty = hasUnsavedChanges(draft, collection);
  const menuItems = collection ? getMenuItems(collection) : [];
  const updateStickerTemplateState = (nextTemplate: NonNullable<ManageCollection["stickerTemplate"]>) => {
    setCollection((current) => current ? {
      ...current,
      stickerTemplate: nextTemplate,
      stickerCount: nextTemplate.stickerCount,
      stickerFormat: nextTemplate.format,
    } : current);
  };

  const saveDraft = async () => {
    if (!collection || !draft) {
      return null;
    }

    setSavingDraft(true);

    try {
      const response = await api.updateCollectionConfig(collection.id, draft, collection.configVersion);
      setCollection(response.collection);
      setDraft(response.collection.draftConfig);
      setPublishJob(response.collection.activePublishJob ?? null);
      setError(null);
      return response.collection;
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      return null;
    } finally {
      setSavingDraft(false);
    }
  };

  const publishDraft = async () => {
    if (!collection || !draft) {
      return;
    }

    setPublishing(true);

    try {
      const freshCollection = dirty ? await saveDraft() : collection;

      if (!freshCollection) {
        return;
      }

      const response = await api.publishCollectionConfig(freshCollection.id, freshCollection.configVersion);
      setCollection(response.collection);
      setDraft(response.collection.draftConfig);
      setPublishJob(response.job);
      setError(null);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setPublishing(false);
    }
  };

  const retryPublish = async () => {
    if (!publishJob) {
      return;
    }

    setPublishing(true);

    try {
      const response = await api.retryPublishJob(publishJob.id);
      setPublishJob(response.job);
      if (response.collection) {
        setCollection(response.collection);
        setDraft(response.collection.draftConfig);
      }
      setError(null);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      setPublishing(false);
    }
  };

  const cancelPublish = async () => {
    if (!publishJob) {
      return;
    }

    try {
      const response = await api.cancelPublishJob(publishJob.id);
      setPublishJob(response.job);
      if (response.collection) {
        setCollection(response.collection);
        setDraft(response.collection.draftConfig);
      }
      setPublishing(false);
      setError(null);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    }
  };

  const deployNftContract = async () => {
    if (!collection) {
      return;
    }

    if (!isTonConnectionRestored) {
      setError("Wallet connection is still restoring. Try again in a moment.");
      return;
    }

    if (!tonWallet) {
      await tonConnectUI.openModal();
      return;
    }

    setDeployingContract(true);
    setContractDeployMessage("Preparing TON NFT collection contract...");

    try {
      const prepared = await api.prepareNftContractDeploy(collection.id);
      setContractDeployMessage("Confirm deploy in your TON wallet...");
      const transactionResult = await tonConnectUI.sendTransaction(prepared.transaction);
      setContractDeployMessage("Checking contract deploy on TON...");
      const response = await api.confirmNftContractDeploy(collection.id, {
        orderId: prepared.order.id,
        boc: transactionResult.boc,
      });
      setCollection(response.collection);
      setDraft(response.collection.draftConfig);
      setPublishJob(response.collection.activePublishJob ?? null);
      setContractDeployMessage(
        response.contract.status === "deployed"
          ? "TON NFT collection contract is deployed."
          : "Deploy submitted. TON indexer may need a little time to mark it active.",
      );
      setError(null);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      setContractDeployMessage(null);
    } finally {
      setDeployingContract(false);
    }
  };

  const refreshNftContract = async () => {
    if (!collection) {
      return;
    }

    setDeployingContract(true);
    setContractDeployMessage("Checking TON contract status...");

    try {
      const response = await api.refreshNftContractDeploy(collection.id);
      setCollection(response.collection);
      setDraft(response.collection.draftConfig);
      setPublishJob(response.collection.activePublishJob ?? null);
      setContractDeployMessage(
        response.contract.status === "deployed"
          ? "TON NFT collection contract is active."
          : "Still waiting for TON indexer. Try again in a few seconds.",
      );
      setError(null);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      setContractDeployMessage(null);
    } finally {
      setDeployingContract(false);
    }
  };

  const fulfillNextNftItem = async (fulfillmentId?: string | null) => {
    if (!collection) {
      return;
    }

    if (!isTonConnectionRestored) {
      setError("Wallet connection is still restoring. Try again in a moment.");
      return;
    }

    if (!tonWallet) {
      await tonConnectUI.openModal();
      return;
    }

    setFulfillingItem(true);
    setFulfillmentMessage("Preparing NFT item mint transaction...");

    try {
      const batchLimit = fulfillmentId ? 1 : Math.min(4, Math.max(1, collection.onChainFulfillment.pending));
      const prepared = await api.prepareNftItemFulfillment(collection.id, { fulfillmentId, limit: batchLimit });
      const preparedFulfillments = prepared.fulfillments?.length ? prepared.fulfillments : [prepared.fulfillment];
      const preparedLabel = preparedFulfillments.length === 1
        ? preparedFulfillments[0].tokenId
        : `${preparedFulfillments.length} NFT items`;
      setFulfillmentMessage(`Confirm mint for ${preparedLabel} in your wallet...`);
      const transactionResult = await tonConnectUI.sendTransaction(prepared.transaction);
      setFulfillmentMessage("Saving fulfillment status...");
      const response = await api.confirmNftItemFulfillment(collection.id, {
        fulfillmentIds: preparedFulfillments.map((item) => item.id),
        boc: transactionResult.boc,
      });
      setCollection(response.collection);
      setDraft(response.collection.draftConfig);
      setPublishJob(response.collection.activePublishJob ?? null);
      setFulfillmentMessage(`${preparedLabel} mint transaction submitted.`);
      setError(null);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      setFulfillmentMessage(null);
    } finally {
      setFulfillingItem(false);
    }
  };

  const refreshNftItemFulfillment = async (fulfillmentId?: string | null) => {
    if (!collection) {
      return;
    }

    setFulfillingItem(true);
    setFulfillmentMessage("Checking NFT item on TON...");

    try {
      const response = await api.refreshNftItemFulfillment(collection.id, fulfillmentId);
      setCollection(response.collection);
      setDraft(response.collection.draftConfig);
      setPublishJob(response.collection.activePublishJob ?? null);
      setFulfillmentMessage(
        response.verification?.verified
          ? "NFT item is active and owner matches."
          : "NFT item is not fully indexed yet. Try again in a few seconds.",
      );
      setError(null);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      setFulfillmentMessage(null);
    } finally {
      setFulfillingItem(false);
    }
  };

  if (loading && !collection) {
    return (
      <div className="px-4 py-16 text-center">
        <p className="text-sm text-foreground mb-1">Loading management panel...</p>
        <p className="text-xs text-muted-foreground">Preparing collection controls</p>
      </div>
    );
  }

  if (!collection || !draft) {
    return (
      <div className="px-4 py-16 text-center">
        <p className="text-sm text-foreground mb-1">Collection unavailable</p>
        <p className="text-xs text-destructive">{error ?? "Unknown error"}</p>
      </div>
    );
  }

  if (!tab) {
    return (
      <div className="px-4 pt-3 pb-6">
        <button onClick={() => navigate("/dashboard")} className="flex items-center gap-1 text-xs text-muted-foreground active:text-foreground mb-4">
          <ArrowLeft className="w-3.5 h-3.5" /> Dashboard
        </button>

        <div className="mb-5 flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-primary/20 flex items-center justify-center text-primary text-lg">{collection.avatarText}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-foreground">{collection.name}</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${getStatusBadgeClass(collection.status)}`}>{collection.status}</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${collection.executionMode === "on_chain" ? "bg-emerald-500/20 text-emerald-400" : "bg-amber-500/20 text-amber-400"}`}>
                {collection.executionMode === "on_chain" ? "On-chain" : "Demo mint"}
              </span>
              <span className="text-[10px] text-muted-foreground">{collection.minted.toLocaleString()} / {collection.total.toLocaleString()}</span>
              {collection.hasDraftChanges && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400">Draft Pending</span>}
            </div>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-2 min-[420px]:grid-cols-4">
          {[
            { label: "Revenue", value: collection.revenue },
            { label: "Wallets", value: collection.holders },
            { label: "Phase", value: getActivePhaseName(collection) },
            { label: "Mode", value: collection.executionMode === "on_chain" ? "TON" : "Demo" },
          ].map((item) => (
            <div key={item.label} className="bg-card border border-border rounded-xl p-3 text-center">
              <div className="text-sm text-foreground">{item.value}</div>
              <div className="text-[9px] text-muted-foreground">{item.label}</div>
            </div>
          ))}
        </div>

        <div className="w-full h-2 rounded-full bg-secondary mb-5">
          <div className="h-full rounded-full bg-primary" style={{ width: `${(collection.minted / Math.max(1, collection.total)) * 100}%` }} />
        </div>
        {error && <p className="text-[10px] text-destructive mb-4">{error}</p>}

        <div className="space-y-1">
          {menuItems.map((item) => (
            <button key={item.id} onClick={() => setTab(item.id)} className="w-full flex items-center gap-3 p-3.5 rounded-2xl active:bg-secondary/70 text-foreground bg-card border border-border">
              <item.icon className="w-4 h-4 text-primary" />
              <span className="flex-1 text-sm text-left">{item.label}</span>
            </button>
          ))}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
          <Link to={`/collection/${collection.id}`} className="flex items-center justify-center gap-1.5 py-2.5 bg-card border border-border rounded-2xl text-xs text-foreground active:bg-secondary">
            <ExternalLink className="w-3.5 h-3.5" /> View Mint
          </Link>
          <button onClick={() => void navigator.clipboard?.writeText(collection.links.mintPage)} className="flex items-center justify-center gap-1.5 py-2.5 bg-card border border-border rounded-2xl text-xs text-foreground active:bg-secondary">
            <Copy className="w-3.5 h-3.5" /> Copy Link
          </button>
        </div>
      </div>
    );
  }

  const showEditorActions = ["details", "traits", "phases", "allowlist"].includes(tab);

  return (
    <div className="px-4 pt-3 pb-6">
      <button onClick={() => setTab(null)} className="flex items-center gap-1 text-xs text-muted-foreground active:text-foreground mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back
      </button>
      {error && <p className="text-[10px] text-destructive mb-4">{error}</p>}

      {showEditorActions && (
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
          <div className="min-w-0">
            <div className="text-xs text-foreground">Draft v{collection.configVersion}</div>
            <div className="twa-text-break text-[10px] text-muted-foreground">
              {collection.publishedAt ? `Published ${new Date(collection.publishedAt).toLocaleString()}` : "Not published yet"}
            </div>
          </div>
          <div className="flex flex-col gap-2 min-[380px]:flex-row">
            <button onClick={() => void saveDraft()} disabled={!dirty || savingDraft || publishing || publishInFlight} className="px-3 py-2 rounded-xl bg-secondary border border-border text-xs text-foreground disabled:opacity-50">
              {savingDraft ? "Saving..." : "Save Draft"}
            </button>
            <button onClick={() => void publishDraft()} disabled={savingDraft || publishing || publishInFlight} className="px-3 py-2 rounded-xl bg-primary text-primary-foreground text-xs disabled:opacity-50 flex items-center gap-1.5">
              {publishing || publishInFlight ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Publishing</> : "Publish Page"}
            </button>
          </div>
        </div>
      )}

      {publishJob && (
        <div className="mb-4 rounded-2xl border border-border bg-card p-4">
          <div className="mb-2 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs text-foreground">
                {publishJob.status === "completed"
                  ? "Publish completed"
                  : publishJob.status === "failed"
                    ? "Publish failed"
                    : "Publish in progress"}
              </div>
              <div className="text-[10px] text-muted-foreground">
                Job {publishJob.id.slice(0, 8)} · target config v{publishJob.expectedVersion}
              </div>
            </div>
            <div className="text-[10px] text-muted-foreground">{publishJob.progress}%</div>
          </div>
          <div className="mb-2 h-2 rounded-full bg-secondary">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${publishJob.progress}%` }} />
          </div>
          {publishJob.error && <div className="text-[10px] text-destructive">{publishJob.error}</div>}
          {publishInFlight && <div className="text-[10px] text-muted-foreground">Редактирование временно заблокировано, пока backend собирает опубликованную версию коллекции.</div>}
          {!publishInFlight && publishJob.status === "failed" && (
            <div className="mt-3 flex flex-col gap-2 min-[380px]:flex-row">
              <button onClick={() => void retryPublish()} disabled={publishing} className="px-3 py-2 rounded-xl bg-primary text-primary-foreground text-xs disabled:opacity-50">
                Retry Publish
              </button>
            </div>
          )}
          {!publishInFlight && publishJob.status === "canceled" && (
            <div className="mt-3 flex flex-col gap-2 min-[380px]:flex-row">
              <button onClick={() => void retryPublish()} disabled={publishing} className="px-3 py-2 rounded-xl bg-primary text-primary-foreground text-xs disabled:opacity-50">
                Resume Publish
              </button>
            </div>
          )}
          {publishInFlight && (
            <div className="mt-3 flex flex-col gap-2 min-[380px]:flex-row">
              <button onClick={() => void cancelPublish()} className="px-3 py-2 rounded-xl bg-secondary border border-border text-xs text-foreground">
                Cancel Publish
              </button>
            </div>
          )}
        </div>
      )}

      {tab === "overview" && (
        <div className="space-y-4">
          <div className="bg-card border border-border rounded-2xl p-4">
            <div className="flex items-center justify-between gap-3 mb-3">
              <h2 className="text-lg text-foreground">Overview</h2>
              {collection.hasDraftChanges ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-1 text-[10px] text-amber-400">Draft Pending</span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-1 text-[10px] text-emerald-400"><CheckCircle2 className="w-3 h-3" /> Live</span>
              )}
            </div>
            <CollectionConfigReview draft={draft} />
          </div>
          {collection.kind === "nft" && collection.executionMode === "on_chain" && (
            <div className="bg-card border border-border rounded-2xl p-4">
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg text-foreground">TON NFT Contract</h2>
                  <div className="text-[11px] text-muted-foreground">
                    Deploy the collection contract from your wallet. Metadata links are generated by OnMint.
                  </div>
                </div>
                <span className={`rounded-full px-2 py-1 text-[10px] ${
                  collection.tonNftContract?.status === "deployed"
                    ? "bg-emerald-500/20 text-emerald-400"
                    : collection.tonNftContract?.status === "submitted"
                      ? "bg-amber-500/20 text-amber-400"
                      : "bg-secondary text-muted-foreground"
                }`}>
                  {collection.tonNftContract?.status === "deployed"
                    ? "Deployed"
                    : collection.tonNftContract?.status === "submitted"
                      ? "Submitted"
                      : "Not deployed"}
                </span>
              </div>
              {collection.tonNftContract?.address && (
                <button
                  onClick={() => void navigator.clipboard?.writeText(collection.tonNftContract?.address ?? "")}
                  className="mb-3 flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-secondary/40 px-3 py-2 text-left"
                >
                  <span className="truncate font-mono text-[10px] text-muted-foreground">{collection.tonNftContract.address}</span>
                  <Copy className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </button>
              )}
              {contractDeployMessage && (
                <div className="mb-3 rounded-xl border border-primary/20 bg-primary/10 px-3 py-2 text-[11px] text-primary">
                  {contractDeployMessage}
                </div>
              )}
              <div className="flex flex-col gap-2 min-[380px]:flex-row">
                <button
                  onClick={() => void deployNftContract()}
                  disabled={deployingContract || collection.tonNftContract?.status === "deployed" || collection.tonNftContract?.status === "submitted"}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2 text-xs text-primary-foreground disabled:opacity-50"
                >
                  {deployingContract ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
                  {collection.tonNftContract?.status === "deployed"
                    ? "Contract deployed"
                    : collection.tonNftContract?.status === "submitted"
                      ? "Deploy submitted"
                      : "Deploy with wallet"}
                </button>
                {collection.tonNftContract?.address && collection.tonNftContract.status !== "deployed" && (
                  <button
                    onClick={() => void refreshNftContract()}
                    disabled={deployingContract}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-xs text-foreground disabled:opacity-50"
                  >
                    {deployingContract ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                    Refresh status
                  </button>
                )}
                {collection.tonNftContract?.collectionContentUrl && (
                  <a
                    href={collection.tonNftContract.collectionContentUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-xs text-foreground"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Metadata
                  </a>
                )}
              </div>
            </div>
          )}
          {collection.kind === "nft" && collection.executionMode === "on_chain" && (
            <div className="bg-card border border-border rounded-2xl p-4">
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg text-foreground">On-chain Fulfillment</h2>
                  <div className="text-[11px] text-muted-foreground">
                    Paid mints wait here until the collection owner wallet signs the NFT item mint transaction.
                  </div>
                </div>
                <span className="rounded-full bg-secondary px-2 py-1 text-[10px] text-muted-foreground">
                  {collection.onChainFulfillment.pending} pending
                </span>
              </div>
              <div className="mb-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-secondary p-2.5">
                  <div className="text-sm text-foreground">{collection.onChainFulfillment.pending}</div>
                  <div className="text-[10px] text-muted-foreground">Pending</div>
                </div>
                <div className="rounded-xl bg-secondary p-2.5">
                  <div className="text-sm text-foreground">{collection.onChainFulfillment.submitted}</div>
                  <div className="text-[10px] text-muted-foreground">Submitted</div>
                </div>
                <div className="rounded-xl bg-secondary p-2.5">
                  <div className="text-sm text-foreground">{collection.onChainFulfillment.total}</div>
                  <div className="text-[10px] text-muted-foreground">Total</div>
                </div>
              </div>
              {fulfillmentMessage && (
                <div className="mb-3 rounded-xl border border-primary/20 bg-primary/10 px-3 py-2 text-[11px] text-primary">
                  {fulfillmentMessage}
                </div>
              )}
              <button
                onClick={() => void fulfillNextNftItem()}
                disabled={fulfillingItem || collection.tonNftContract?.status !== "deployed" || collection.onChainFulfillment.pending <= 0}
                className="mb-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2 text-xs text-primary-foreground disabled:opacity-50"
              >
                {fulfillingItem ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
                {collection.onChainFulfillment.pending > 1
                  ? `Fulfill next ${Math.min(4, collection.onChainFulfillment.pending)} NFT items`
                  : "Fulfill next NFT item"}
              </button>
              <button
                onClick={() => void refreshNftItemFulfillment()}
                disabled={fulfillingItem || collection.tonNftContract?.status !== "deployed" || collection.onChainFulfillment.items.every((item) => item.status === "fulfilled" || item.status === "pending")}
                className="mb-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-xs text-foreground disabled:opacity-50"
              >
                {fulfillingItem ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                Refresh item status
              </button>
              {collection.onChainFulfillment.items.length === 0 ? (
                <div className="rounded-xl border border-border bg-secondary/30 px-3 py-3 text-center text-[11px] text-muted-foreground">
                  Paid on-chain NFT item mints will appear here.
                </div>
              ) : (
                <div className="space-y-2">
                  {collection.onChainFulfillment.items.slice(0, 5).map((item) => (
                    <div key={item.id} className="rounded-xl border border-border bg-secondary/30 p-3">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <div className="text-xs text-foreground">{item.tokenId}</div>
                        <span className={`rounded-full px-2 py-1 text-[10px] ${
                          item.status === "submitted" || item.status === "fulfilled"
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-amber-500/15 text-amber-300"
                        }`}>
                          {item.status}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[10px] text-muted-foreground">{item.walletAddress}</div>
                      {item.itemAddress && <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground">{item.itemAddress}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {collection.kind === "sticker_pack" && collection.stickerTemplate && (
            <div className="bg-card border border-border rounded-2xl p-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h2 className="text-lg text-foreground">Sticker Pack</h2>
                <span className="rounded-full bg-secondary px-2 py-1 text-[10px] text-muted-foreground">
                  {collection.stickerTemplate.format.toUpperCase()} · {collection.stickerTemplate.stickerCount} stickers
                </span>
              </div>
              <div className="text-[11px] text-muted-foreground mb-3">
                Claim mode: {collection.stickerClaimMode === "live" ? "Live bot createNewStickerSet flow" : "Mock/dev Telegram claim flow"}.
              </div>
              {collection.stickerTemplate.heroPreviewUrl && (
                <div className="overflow-hidden rounded-2xl border border-border">
                  <img src={collection.stickerTemplate.heroPreviewUrl} alt={collection.stickerTemplate.title} className="h-40 w-full object-cover" />
                </div>
              )}
            </div>
          )}
          {collection.previewItems.length > 0 && (
            <div className="bg-card border border-border rounded-2xl p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-lg text-foreground">Imported Preview</h2>
                <button onClick={() => setTab("assets")} className="text-[10px] text-primary">Open assets</button>
              </div>
              <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-3">
                {collection.previewItems.slice(0, 6).map((item) => (
                  <div key={item.id} className="overflow-hidden rounded-2xl border border-border bg-secondary/30">
                    <div className="aspect-square overflow-hidden">
                      <ImageWithFallback src={item.imageUrl ?? undefined} alt={item.itemName} className="h-full w-full object-cover" />
                    </div>
                    <div className="p-2.5">
                      <div className="truncate text-[11px] text-foreground">{item.itemName}</div>
                      <div className="text-[10px] text-muted-foreground">{item.attributes.length} attrs</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "assets" && (
        <div className="space-y-4">
          <h2 className="text-lg text-foreground">Imported Assets</h2>
          {collection.previewItems.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-6 text-center">
              <div className="text-sm text-foreground mb-1">No imported preview items</div>
              <div className="text-xs text-muted-foreground">Upload-mode collections will show parsed NFT items here.</div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-3">
              {collection.previewItems.map((item) => (
                <div key={item.id} className="overflow-hidden rounded-2xl border border-border bg-card">
                  <div className="aspect-square overflow-hidden">
                    <ImageWithFallback src={item.imageUrl ?? undefined} alt={item.itemName} className="h-full w-full object-cover" />
                  </div>
                  <div className="space-y-1 p-3">
                    <div className="truncate text-xs text-foreground">{item.itemName}</div>
                    <div className="text-[10px] text-muted-foreground">{item.attributes.length} attributes</div>
                    <div className="truncate text-[10px] text-muted-foreground">#{item.tokenIndex + 1} · {item.baseName}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "stickers" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-sm text-foreground mb-1">Sticker template</div>
            <div className="text-[11px] text-muted-foreground">Edit emoji, keywords, hero sticker and order. Publish stays blocked while any sticker asset is invalid.</div>
          </div>
          <StickerAssetEditor
            template={collection.stickerTemplate}
            onTemplateChange={updateStickerTemplateState}
            onError={setError}
            emptyLabel="No sticker template is linked to this collection yet."
          />
        </div>
      )}

      {tab === "details" && <CollectionDetailsFields draft={draft} onChange={setDraft} />}
      {tab === "traits" && <TraitGroupsEditor traits={draft.traits} onChange={(traits) => setDraft({ ...draft, traits })} optional={draft.mode === "upload"} />}
      {tab === "phases" && (
        <SalePhasesEditor
          phases={draft.salePhases}
          allowlistSegments={draft.allowlistSegments}
          defaultPriceTon={draft.priceTon}
          defaultWalletLimit={draft.maxPerWallet}
          onChange={(salePhases) => setDraft({ ...draft, salePhases })}
        />
      )}
      {tab === "allowlist" && (
        <AllowlistSegmentsEditor
          segments={draft.allowlistSegments}
          onChange={(allowlistSegments) => setDraft({ ...draft, allowlistSegments })}
        />
      )}

      {tab === "claims" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-4">
            {[
              { label: "Total", value: collection.stickerClaims.length.toString() },
              { label: "Ready", value: collection.stickerClaims.filter((claim) => claim.status === "ready").length.toString() },
              { label: "Pending", value: collection.stickerClaims.filter((claim) => claim.status === "pending" || claim.status === "creating").length.toString() },
              { label: "Failed", value: collection.stickerClaims.filter((claim) => claim.status === "failed").length.toString() },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-border bg-card p-3 text-center">
                <div className="text-sm text-foreground">{item.value}</div>
                <div className="text-[10px] text-muted-foreground">{item.label}</div>
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-sm text-foreground mb-1">Claims</div>
            <div className="text-[11px] text-muted-foreground">Each successful claim can create a buyer-owned Telegram sticker set copy. MVP soft mode does not revoke already-created packs after resale.</div>
          </div>
          {collection.stickerClaims.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-6 text-center">
              <div className="text-sm text-foreground mb-1">No claims yet</div>
              <div className="text-xs text-muted-foreground">Buyer claims will appear here once collectors start minting and claiming sticker packs.</div>
            </div>
          ) : (
            <div className="space-y-2">
              {collection.stickerClaims.map((claim) => (
                <div key={claim.id} className="rounded-2xl border border-border bg-card p-3">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="text-xs text-foreground">{claim.telegramStickerSetTitle ?? "Telegram sticker set"}</div>
                    <span className={`rounded-full px-2 py-1 text-[10px] ${claim.status === "ready" ? "bg-emerald-500/15 text-emerald-400" : claim.status === "failed" ? "bg-destructive/15 text-destructive" : "bg-secondary text-muted-foreground"}`}>
                      {claim.status}
                    </span>
                  </div>
                  <div className="text-[10px] text-muted-foreground mb-2">{claim.telegramStickerSetName ?? claim.id}</div>
                  {claim.telegramAddUrl ? (
                    <div className="flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate rounded-lg bg-secondary px-3 py-2 text-[10px] text-foreground">{claim.telegramAddUrl}</code>
                      <button onClick={() => void navigator.clipboard?.writeText(claim.telegramAddUrl!)} className="rounded-lg bg-secondary p-2">
                        <Copy className="w-3.5 h-3.5 text-foreground" />
                      </button>
                    </div>
                  ) : (
                    <div className="text-[10px] text-muted-foreground">{claim.errorMessage ?? "Waiting for claim completion."}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "analytics" && (
        <div className="space-y-4">
          <h2 className="text-lg text-foreground">Analytics</h2>
          <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
            {collection.analytics.summary.map((item) => (
              <div key={item.label} className="bg-card border border-border rounded-xl p-3">
                <div className="text-sm text-foreground">{item.value}</div>
                <div className="text-[10px] text-muted-foreground">{item.label}</div>
              </div>
            ))}
          </div>
          <div className="bg-card border border-border rounded-xl p-4">
            <div className="text-xs text-foreground mb-3">Mint Velocity</div>
            <div className="h-32 flex items-end gap-0.5">
              {collection.analytics.velocity.map((value, index) => (
                <div key={index} className="flex-1 bg-primary/30 rounded-t" style={{ height: `${Math.max(10, value)}%` }} />
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "links" && (
        <div className="space-y-4">
          <h2 className="text-lg text-foreground">Links</h2>
          {[
            { label: "Mint Page", value: collection.links.mintPage },
            { label: "Short Link", value: collection.links.shortLink },
          ].map((item) => (
            <div key={item.label} className="bg-card border border-border rounded-xl p-3">
              <div className="text-[10px] text-muted-foreground mb-1.5">{item.label}</div>
              <div className="flex min-w-0 items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-secondary px-3 py-2 text-xs text-foreground">{item.value}</code>
                <button onClick={() => void navigator.clipboard?.writeText(item.value)} className="shrink-0 rounded-lg bg-secondary p-2 active:bg-secondary/70"><Copy className="h-3.5 w-3.5 text-foreground" /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "embed" && (
        <div className="space-y-4">
          <h2 className="text-lg text-foreground">Embed Widget</h2>
          <div className="bg-card border border-border rounded-xl p-4">
            <div className="bg-[#0a0b10] border border-white/10 rounded-xl p-4 text-center">
              <div className="text-white text-xs mb-1.5">{collection.name}</div>
              <div className="text-primary text-sm mb-1.5">{collection.salePhases[0]?.price ?? "0 TON"}</div>
              <div className="text-[10px] text-gray-400 mb-3">{collection.minted.toLocaleString()} / {collection.total.toLocaleString()}</div>
              <button className="px-4 py-2 rounded-lg bg-primary text-white text-xs">Mint</button>
            </div>
          </div>
          <div className="bg-card border border-border rounded-xl p-3">
            <pre className="text-[10px] text-muted-foreground overflow-x-auto">{collection.links.embedCode}</pre>
            <button onClick={() => void navigator.clipboard?.writeText(collection.links.embedCode)} className="mt-2 flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs"><Copy className="w-3 h-3" /> Copy</button>
          </div>
        </div>
      )}

      {tab === "payouts" && (
        <div className="space-y-4">
          <h2 className="text-lg text-foreground">Payouts</h2>
          <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
            <div className="bg-card border border-border rounded-xl p-3">
              <div className="text-[10px] text-muted-foreground mb-0.5">Available</div>
              <div className="text-lg text-foreground">{collection.payouts.available.replace(" TON", "")}</div>
              <div className="text-[10px] text-muted-foreground">TON</div>
            </div>
            <div className="bg-card border border-border rounded-xl p-3">
              <div className="text-[10px] text-muted-foreground mb-0.5">Total</div>
              <div className="text-lg text-foreground">{collection.payouts.total.replace(" TON", "")}</div>
              <div className="text-[10px] text-muted-foreground">TON</div>
            </div>
          </div>
          <div className="bg-card border border-border rounded-xl p-3">
            <div className="text-xs text-foreground mb-2">Split</div>
            <div className="space-y-2">
              {collection.payouts.splits.map((split) => (
                <div key={split.address} className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-secondary p-2.5 text-[10px]">
                  <span className="min-w-0 truncate font-mono text-foreground">{split.address}</span>
                  <span className="shrink-0 text-foreground">{split.share}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "links" || tab === "embed" || tab === "analytics" || tab === "payouts" ? null : (
        <div className="mt-4 flex flex-col gap-1 text-[10px] text-muted-foreground min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
          <div className="inline-flex min-w-0 items-center gap-1">
            <Layers3 className="w-3.5 h-3.5" />
            <span className="truncate">Config version {collection.configVersion}</span>
          </div>
          {dirty && <div className="shrink-0">Unsaved local edits</div>}
        </div>
      )}
    </div>
  );
}
