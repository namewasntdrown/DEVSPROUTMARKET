import { useEffect, useState } from "react";
import { CHAIN, toUserFriendlyAddress, useIsConnectionRestored, useTonConnectUI, useTonWallet } from "@tonconnect/ui-react";
import { useNavigate, useParams } from "react-router";
import { ImageWithFallback } from "./figma/ImageWithFallback";
import {
  ArrowLeft, Bot, CheckCircle2, ChevronDown, ChevronUp, Clock, Copy, Globe,
  Minus, Plus, Send, Share2, Shield, Sticker, Users, Wallet
} from "lucide-react";
import { api, type CollectionDetail, type MintReceipt, type SessionState } from "../lib/api";

const statusColor: Record<string, string> = {
  Live: "bg-emerald-500/20 text-emerald-400",
  "Sold Out": "bg-red-500/20 text-red-400",
  Upcoming: "bg-amber-500/20 text-amber-400",
  Closed: "bg-muted text-muted-foreground",
};

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected error";
}

function getTonWalletName(wallet: { name?: string; device?: { appName?: string } } | null) {
  return [wallet?.name, wallet?.device?.appName]
    .map((value) => value?.trim())
    .find(Boolean) ?? "TON Wallet";
}

function buildWalletSessionPayload(wallet: NonNullable<ReturnType<typeof useTonWallet>>) {
  return {
    walletName: getTonWalletName(wallet),
    walletAppName: wallet.device.appName ?? null,
    walletChain: wallet.account.chain ?? null,
    walletAddress: toUserFriendlyAddress(wallet.account.address, wallet.account.chain === CHAIN.TESTNET),
    walletAddressRaw: wallet.account.address,
    walletPublicKey: wallet.account.publicKey ?? null,
  };
}

function getCollectionViewerKey(params: {
  session: SessionState | null;
  wallet: ReturnType<typeof useTonWallet>;
  isTonConnectionRestored: boolean;
}) {
  const { session, wallet, isTonConnectionRestored } = params;
  const walletAddress = wallet?.account.address ?? session?.walletAddressRaw ?? session?.walletAddress ?? null;

  if (walletAddress) {
    return `wallet:${walletAddress}`;
  }

  if (!isTonConnectionRestored) {
    return "pending";
  }

  return session?.connected ? "connected" : "guest";
}

function getPrimaryActionLabel(params: {
  collection: CollectionDetail;
  hasActivePhase: boolean;
  walletConnected: boolean;
  walletBusy: boolean;
  minting: boolean;
  quantity: number;
  nftContractReady: boolean;
}) {
  const { collection, hasActivePhase, walletConnected, walletBusy, minting, quantity, nftContractReady } = params;

  if (walletBusy) {
    return "Preparing Wallet";
  }

  if (collection.status === "Sold Out" || collection.minted >= collection.total) {
    return "Sold Out";
  }

  if (collection.status === "Upcoming") {
    return "Sale Starts Soon";
  }

  if (!hasActivePhase) {
    return "Mint Closed";
  }

  if (!nftContractReady) {
    return "Waiting for Contract";
  }

  if (collection.remainingPerWallet <= 0) {
    return "Wallet Limit Reached";
  }

  if (!walletConnected) {
    return "Connect Wallet to Mint";
  }

  if (minting) {
    return collection.executionMode === "on_chain" ? "Waiting for Wallet..." : "Minting...";
  }

  if (collection.executionMode === "on_chain") {
    return `Pay ${(quantity * collection.priceTon).toFixed(2)} TON`;
  }

  return `Mint ${quantity} Now`;
}

export function CollectionPage() {
  const [qty, setQty] = useState(1);
  const [tab, setTab] = useState("Mint");
  const [showPhases, setShowPhases] = useState(false);
  const [collection, setCollection] = useState<CollectionDetail | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingSession, setLoadingSession] = useState(true);
  const [syncingWallet, setSyncingWallet] = useState(false);
  const [minting, setMinting] = useState(false);
  const [mintStatusText, setMintStatusText] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimBotStartUrl, setClaimBotStartUrl] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<MintReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const { id = "1" } = useParams();
  const [tonConnectUI] = useTonConnectUI();
  const tonWallet = useTonWallet();
  const isTonConnectionRestored = useIsConnectionRestored();
  const collectionViewerKey = getCollectionViewerKey({
    session,
    wallet: tonWallet,
    isTonConnectionRestored,
  });

  useEffect(() => {
    let cancelled = false;

    setLoading(true);
    setReceipt(null);
    setError(null);
    api.getCollection(id, { viewerKey: collectionViewerKey })
      .then(({ collection: nextCollection }) => {
        if (!cancelled) {
          setCollection(nextCollection);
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
  }, [collectionViewerKey, id]);

  useEffect(() => {
    let cancelled = false;

    setLoadingSession(true);
    api.getSession()
      .then(({ session: nextSession }) => {
        if (!cancelled) {
          setSession(nextSession);
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          setError(getErrorMessage(requestError));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingSession(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isTonConnectionRestored) {
      return;
    }

    let cancelled = false;

    async function syncWalletSession() {
      setSyncingWallet(true);

      try {
        if (tonWallet) {
          const { session: nextSession } = await api.connectWallet(buildWalletSessionPayload(tonWallet));

          if (!cancelled) {
            setSession(nextSession);
            setError(null);
          }
          return;
        }

        const { session: nextSession } = await api.getSession();

        if (!cancelled) {
          setSession(nextSession);
        }
      } catch (requestError) {
        if (!cancelled) {
          setError(getErrorMessage(requestError));
        }
      } finally {
        if (!cancelled) {
          setSyncingWallet(false);
          setLoadingSession(false);
        }
      }
    }

    void syncWalletSession();

    return () => {
      cancelled = true;
    };
  }, [tonWallet, isTonConnectionRestored]);

  useEffect(() => {
    if (!collection) {
      return;
    }

    const maxMintable = Math.min(collection.total - collection.minted, collection.remainingPerWallet);

    if (maxMintable > 0 && qty > maxMintable) {
      setQty(maxMintable);
    }
  }, [collection, qty]);

  useEffect(() => {
    if (!collection?.latestStickerClaim || !["pending", "creating"].includes(collection.latestStickerClaim.status)) {
      return;
    }

    let cancelled = false;
    const timer = window.setInterval(() => {
      void api.getStickerClaim(collection.latestStickerClaim!.id)
        .then((response) => {
          if (!cancelled) {
            setCollection((current) => current ? {
              ...current,
              latestStickerClaim: response.claim,
              stickerClaimMode: response.mode,
            } : current);
          }
        })
        .catch((requestError) => {
          if (!cancelled) {
            setError(getErrorMessage(requestError));
          }
        });
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [collection?.latestStickerClaim]);

  const syncCurrentWalletSession = async () => {
    if (!tonWallet) {
      const { session: nextSession } = await api.getSession();
      setSession(nextSession);
      return nextSession;
    }

    const { session: nextSession } = await api.connectWallet(buildWalletSessionPayload(tonWallet));
    setSession(nextSession);
    return nextSession;
  };

  const handlePrimaryAction = async () => {
    if (!collection) {
      return;
    }

    setError(null);

    const isSoldOut = collection.status === "Sold Out" || collection.minted >= collection.total;
    const isUpcoming = collection.status === "Upcoming";

    if (isSoldOut || isUpcoming) {
      return;
    }

    if (!tonWallet && !session?.connected) {
      await tonConnectUI.openModal();
      return;
    }

    if (collection.executionMode === "on_chain" && !tonWallet) {
      await tonConnectUI.openModal();
      return;
    }

    setMinting(true);
    setMintStatusText(collection.executionMode === "on_chain" ? "Preparing TON payment..." : null);

    try {
      const activeSession = await syncCurrentWalletSession();

      if (!activeSession.connected) {
        throw new Error("Connect a TON wallet before minting");
      }

      const response = collection.executionMode === "on_chain"
        ? await (async () => {
            const prepared = await api.prepareMintTransaction(collection.id, qty);
            setMintStatusText("Confirm payment in your wallet...");
            const transactionResult = await tonConnectUI.sendTransaction(prepared.transaction);
            const boc = transactionResult && typeof transactionResult === "object" && "boc" in transactionResult
              ? String(transactionResult.boc ?? "")
              : "";

            if (!boc) {
              throw new Error("Wallet did not return a signed transaction");
            }

            setMintStatusText("Verifying payment on TON...");
            return api.confirmMintTransaction(collection.id, {
              orderId: prepared.order.id,
              quantity: qty,
              boc,
            }, { viewerKey: collectionViewerKey });
          })()
        : await api.mintCollection(collection.id, qty, { viewerKey: collectionViewerKey });
      setCollection(response.collection);
      setReceipt(response.receipt);
      setQty(1);
      setTab("Mint");
      setShowPhases(false);
      setError(null);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setMinting(false);
      setMintStatusText(null);
    }
  };

  const handleShare = async () => {
    const shareUrl = window.location.href;

    if (navigator.share) {
      try {
        await navigator.share({
          title: collection?.name ?? "Mint",
          url: shareUrl,
        });
        return;
      } catch {
        // Fall back to clipboard when share sheet is dismissed or unavailable.
      }
    }

    await navigator.clipboard?.writeText(shareUrl);
  };

  const handleClaimStickerPack = async () => {
    if (!collection || collection.kind !== "sticker_pack") {
      return;
    }

    setClaiming(true);
    setError(null);

    try {
      const response = await api.claimStickerPack(collection.id);
      setCollection((current) => current ? {
        ...current,
        latestStickerClaim: response.claim,
        stickerClaimMode: response.mode,
      } : current);
      setClaimBotStartUrl(response.botStartUrl);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setClaiming(false);
    }
  };

  if (loading && !collection) {
    return (
      <div className="px-4 py-16 text-center">
        <p className="text-sm text-foreground mb-1">Loading collection...</p>
        <p className="text-xs text-muted-foreground">Fetching mint page data</p>
      </div>
    );
  }

  if (!collection) {
    return (
      <div className="px-4 py-16 text-center">
        <p className="text-sm text-foreground mb-1">Collection unavailable</p>
        <p className="twa-text-break text-xs text-destructive">{error ?? "Unknown error"}</p>
      </div>
    );
  }

  const activePhase = collection.salePhases.find(phase => phase.status === "Active") ?? null;
  const tabs = collection.kind === "sticker_pack" ? ["Mint", "Stickers", "Activity"] : ["Mint", "Items", "Activity"];
  const progress = collection.total > 0 ? (collection.minted / collection.total) * 100 : 0;
  const remainingSupply = Math.max(0, collection.total - collection.minted);
  const maxMintable = Math.max(0, Math.min(collection.remainingPerWallet, remainingSupply));
  const walletConnected = Boolean(tonWallet) || Boolean(session?.connected);
  const walletBusy = loadingSession || syncingWallet || !isTonConnectionRestored;
  const isSoldOut = collection.status === "Sold Out" || remainingSupply === 0;
  const isUpcoming = collection.status === "Upcoming";
  const isClosed = !activePhase && !isSoldOut && !isUpcoming;
  const nftContractReady = collection.kind !== "nft"
    || collection.executionMode !== "on_chain"
    || collection.tonNftContract?.status === "deployed";
  const primaryActionLabel = getPrimaryActionLabel({
    collection,
    hasActivePhase: Boolean(activePhase),
    walletConnected,
    walletBusy,
    minting,
    quantity: qty,
    nftContractReady,
  });
  const primaryActionDisabled = walletBusy || minting || isSoldOut || isUpcoming || isClosed || !nftContractReady || (walletConnected && collection.remainingPerWallet <= 0);
  const previewCards = collection.previewItems.length > 0
    ? collection.previewItems.map((item) => ({
        key: item.id,
        image: item.imageUrl,
        title: item.itemName,
        subtitle: `${item.attributes.length} attrs`,
      }))
    : collection.previewImages.map((image, index) => ({
        key: `legacy-preview-${index}`,
        image,
        title: `NFT ${index + 1}`,
        subtitle: "Preview",
      }));
  const resourceButtons = [
    collection.websiteUrl ? { icon: Globe, label: "Website", action: () => window.open(collection.websiteUrl, "_blank", "noopener,noreferrer") } : null,
    collection.telegramUrl ? { icon: Send, label: "Telegram", action: () => window.open(collection.telegramUrl, "_blank", "noopener,noreferrer") } : null,
    collection.contractAddress ? { icon: Copy, label: collection.contractAddress, action: () => void navigator.clipboard?.writeText(collection.contractAddress) } : null,
  ].filter(Boolean) as Array<{ icon: typeof Globe; label: string; action: () => void }>;

  return (
    <div>
      <div className="relative h-36 overflow-hidden">
        <ImageWithFallback src={collection.bannerImage} alt={collection.name} className="w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-transparent" />
        <button onClick={() => navigate(-1)} className="absolute top-3 left-3 w-8 h-8 rounded-full bg-black/40 backdrop-blur flex items-center justify-center">
          <ArrowLeft className="w-4 h-4 text-white" />
        </button>
        <button onClick={() => void handleShare()} className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/40 backdrop-blur flex items-center justify-center">
          <Share2 className="w-4 h-4 text-white" />
        </button>
      </div>

        <div className="px-4 -mt-8 relative z-10">
        <div className="flex items-end gap-3 mb-4">
          <div className="w-16 h-16 rounded-2xl bg-primary/20 border-[3px] border-background flex items-center justify-center text-primary text-xl shrink-0">{collection.avatarText}</div>
          <div className="min-w-0 flex-1 pb-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <h1 className="truncate text-lg text-foreground">{collection.name}</h1>
              {collection.verified && <Shield className="w-3.5 h-3.5 text-primary" />}
              {collection.kind === "sticker_pack" && <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] text-cyan-300">Sticker Pack</span>}
              {collection.kind === "sbt" && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-300">Experimental SBT</span>}
            </div>
            <div className="truncate text-xs text-muted-foreground">by {collection.creator}</div>
          </div>
        </div>

        <p className="text-xs text-muted-foreground mb-3 leading-relaxed">{collection.description}</p>
        {error && <p className="twa-text-break mb-3 text-[10px] text-destructive">{error}</p>}

        <div className="flex gap-2 mb-4 overflow-x-auto scrollbar-hide">
          {resourceButtons.map(button => (
            <button key={button.label} onClick={button.action} className="flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2.5 py-1.5 text-[10px] text-muted-foreground whitespace-nowrap active:text-foreground">
              <button.icon className="w-3 h-3 shrink-0" /> <span className="max-w-28 truncate">{button.label}</span>
            </button>
          ))}
          {collection.executionMode === "simulation" && (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-300 whitespace-nowrap">
              Simulation mint
            </span>
          )}
          {collection.executionMode === "on_chain" && (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1.5 text-[10px] text-emerald-300 whitespace-nowrap">
              TON payment
            </span>
          )}
        </div>

        <div className="mb-4 flex gap-1 overflow-x-auto rounded-2xl bg-secondary p-1 scrollbar-hide">
          {tabs.map(item => (
            <button key={item} onClick={() => setTab(item)} className={`min-w-0 flex-1 shrink-0 rounded-xl py-2 text-center text-xs transition-colors ${tab === item ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
              {item}
            </button>
          ))}
        </div>

        {tab === "Mint" && (
          <div className="space-y-4">
            {receipt && (
              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-foreground mb-0.5">
                      {collection.kind === "nft" && collection.executionMode === "on_chain" ? "Payment confirmed" : "Mint complete"}
                    </div>
                    <div className="text-[11px] text-muted-foreground mb-2">
                      {collection.kind === "nft" && collection.executionMode === "on_chain"
                        ? `${receipt.mintedCount} NFT item${receipt.mintedCount === 1 ? "" : "s"} queued for on-chain fulfillment after ${receipt.totalTon} TON payment.`
                        : `${receipt.mintedCount} item${receipt.mintedCount === 1 ? "" : "s"} minted for ${receipt.totalTon} TON`}
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {receipt.tokenIds.map(tokenId => (
                        <span key={tokenId} className="px-2 py-1 rounded-full bg-background/60 text-[10px] text-emerald-300">
                          {tokenId}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span className="min-w-0 flex-1 truncate pr-2 text-left">{receipt.walletAddress ?? "TON Wallet"}</span>
                      <span>{receipt.remainingSupply} left</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="bg-card border border-border rounded-2xl p-4 space-y-3.5">
	              <div className="flex flex-col gap-1 min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
	                <span className={`text-[10px] px-2 py-0.5 rounded-full ${statusColor[collection.status] ?? "bg-muted text-muted-foreground"}`}>
	                  {collection.status}
	                </span>
	                <span className="flex items-center gap-1 text-[10px] text-muted-foreground"><Clock className="w-3 h-3 shrink-0" /> {isSoldOut ? "Mint closed" : collection.timeLeft}</span>
	              </div>

	              <div className="flex flex-col gap-1 text-sm min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
	                <span className="truncate text-muted-foreground">{activePhase?.name ?? "Sale Phase"}</span>
	                <span className="text-primary">{activePhase?.price ?? collection.price}</span>
	              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-muted-foreground">Progress</span>
                  <span className="text-foreground">{collection.minted.toLocaleString()} / {collection.total.toLocaleString()}</span>
                </div>
                <div className="w-full h-2 rounded-full bg-secondary">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
                </div>
              </div>

	              <div className="grid grid-cols-2 gap-2 text-center min-[380px]:grid-cols-3">
                <div className="bg-secondary rounded-xl p-2.5">
                  <div className="text-sm text-foreground">{remainingSupply.toLocaleString()}</div>
                  <div className="text-[10px] text-muted-foreground">Left</div>
                </div>
                <div className="bg-secondary rounded-xl p-2.5">
                  <div className="text-sm text-foreground">{collection.walletMintedCount}</div>
                  <div className="text-[10px] text-muted-foreground">This Phase</div>
                </div>
                <div className="bg-secondary rounded-xl p-2.5">
                  <div className="text-sm text-foreground">{collection.remainingPerWallet}</div>
                  <div className="text-[10px] text-muted-foreground">Phase Left</div>
                </div>
              </div>

	              <div className="flex flex-col gap-1 min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
	                <span className="text-xs text-muted-foreground">Limit: {collection.maxPerWallet} in this phase</span>
	                <span className="text-xs text-muted-foreground">{walletConnected ? "Wallet ready" : "Wallet required"}</span>
	              </div>

              <div className="flex items-center justify-between bg-secondary rounded-2xl p-3">
                <button
                  onClick={() => setQty(Math.max(1, qty - 1))}
                  disabled={qty <= 1 || maxMintable === 0}
                  className="w-9 h-9 rounded-xl bg-card border border-border flex items-center justify-center active:bg-card/70 disabled:opacity-40"
                >
                  <Minus className="w-4 h-4 text-foreground" />
                </button>
                <div className="text-center">
                  <div className="text-xl text-foreground">{qty}</div>
                  <div className="text-[10px] text-muted-foreground">{(qty * collection.priceTon).toFixed(1)} TON total</div>
                </div>
                <button
                  onClick={() => setQty(Math.min(maxMintable, qty + 1))}
                  disabled={qty >= maxMintable || maxMintable === 0}
                  className="w-9 h-9 rounded-xl bg-card border border-border flex items-center justify-center active:bg-card/70 disabled:opacity-40"
                >
                  <Plus className="w-4 h-4 text-foreground" />
                </button>
              </div>

              <button
                onClick={() => void handlePrimaryAction()}
                disabled={primaryActionDisabled}
                className={`w-full py-3.5 rounded-2xl text-sm flex items-center justify-center gap-2 disabled:opacity-60 ${
                  walletConnected && !primaryActionDisabled ? "bg-primary text-primary-foreground active:bg-primary/80" : "bg-secondary border border-border text-foreground"
                }`}
              >
                <Wallet className="w-4 h-4" /> {primaryActionLabel}
              </button>

              {mintStatusText && (
                <div className="rounded-xl bg-primary/10 px-3 py-2 text-center text-[10px] text-primary">
                  {mintStatusText}
                </div>
              )}

              <div className="text-[10px] text-muted-foreground leading-relaxed">
                {isSoldOut && "Mint is closed. This collection is fully sold out."}
                {!isSoldOut && isUpcoming && `Mint is not live yet. ${collection.timeLeft}.`}
                {!isSoldOut && !isUpcoming && !nftContractReady && "Creator is preparing the TON NFT contract. Minting opens after the contract is deployed."}
                {!isSoldOut && !isUpcoming && nftContractReady && !walletConnected && "Connect a TON wallet to continue with minting."}
                {!isSoldOut && !isUpcoming && nftContractReady && walletConnected && collection.remainingPerWallet <= 0 && "This wallet already reached the current phase limit."}
                {!isSoldOut && !isUpcoming && nftContractReady && walletConnected && collection.remainingPerWallet > 0 && `You can mint up to ${collection.remainingPerWallet} more item${collection.remainingPerWallet === 1 ? "" : "s"} in this phase.`}
              </div>
            </div>

            {collection.kind === "sticker_pack" && (
              <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm text-foreground">Telegram sticker pack claim</div>
                    <div className="text-[11px] text-muted-foreground mt-1">
                      One minted collectible unlocks one buyer-owned Telegram sticker pack copy through OnMint Bot.
                    </div>
                  </div>
                  <span className={`rounded-full px-2 py-1 text-[10px] ${collection.stickerClaimMode === "live" ? "bg-emerald-500/15 text-emerald-400" : "bg-amber-500/15 text-amber-300"}`}>
                    {collection.stickerClaimMode === "live" ? "Live bot" : "Mock/dev"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-xl bg-secondary p-3">
                    <div className="text-sm text-foreground">{collection.stickerCount}</div>
                    <div className="text-[10px] text-muted-foreground">Stickers</div>
                  </div>
                  <div className="rounded-xl bg-secondary p-3">
                    <div className="text-sm text-foreground">{collection.stickerFormat?.toUpperCase() ?? "MIXED"}</div>
                    <div className="text-[10px] text-muted-foreground">Format</div>
                  </div>
                </div>

                {collection.latestStickerClaim?.status === "ready" && collection.latestStickerClaim.telegramAddUrl ? (
                  <div className="grid gap-2 min-[380px]:grid-cols-2">
                    <button onClick={() => window.open(collection.latestStickerClaim!.telegramAddUrl!, "_blank", "noopener,noreferrer")} className="rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground">
                      Open Sticker Pack
                    </button>
                    <button onClick={() => void navigator.clipboard?.writeText(collection.latestStickerClaim!.telegramAddUrl!)} className="rounded-2xl border border-border px-4 py-3 text-sm text-foreground">
                      Copy URL
                    </button>
                  </div>
                ) : (
                  <button onClick={() => void handleClaimStickerPack()} disabled={claiming} className="w-full rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground disabled:opacity-60 inline-flex items-center justify-center gap-2">
                    {claiming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
                    {claiming ? "Claiming..." : "Claim Telegram Sticker Pack"}
                  </button>
                )}

                {claimBotStartUrl && (
                  <button onClick={() => window.open(claimBotStartUrl, "_blank", "noopener,noreferrer")} className="w-full rounded-2xl border border-border px-4 py-3 text-sm text-foreground">
                    Open OnMint Bot
                  </button>
                )}

                {collection.latestStickerClaim && (
                  <div className="rounded-xl bg-secondary p-3 text-[11px] text-muted-foreground">
                    <div className="text-foreground mb-1">Claim status: {collection.latestStickerClaim.status}</div>
                    {collection.latestStickerClaim.errorMessage ? collection.latestStickerClaim.errorMessage : "Claimed packs remain with the buyer in MVP soft mode, even after resale."}
                  </div>
                )}

                {!session?.isWalletVerified && (
                  <div className="text-[10px] text-muted-foreground">
                    Claim requires Telegram auth, a connected wallet and successful ton-proof verification.
                  </div>
                )}
              </div>
            )}

            <button onClick={() => setShowPhases(!showPhases)} className="w-full flex items-center justify-between p-3.5 bg-card border border-border rounded-2xl text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Sale Phases</span>
              {showPhases ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {showPhases && (
              <div className="space-y-2">
                {collection.salePhases.map(phase => (
	                  <div key={phase.id} className={`flex flex-col gap-2 p-3 text-xs min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between rounded-2xl ${phase.status === "Active" ? "bg-primary/10 border border-primary/20" : "bg-secondary"}`}>
	                    <div className="min-w-0">
	                      <div className="truncate text-foreground">{phase.name}</div>
	                      <div className="text-muted-foreground text-[10px]">{phase.price}</div>
	                    </div>
	                    <div className="text-left min-[380px]:text-right">
	                      <div className="text-foreground">{phase.minted.toLocaleString()} minted</div>
	                      <span className={`text-[10px] px-2 py-0.5 rounded-full ${phase.status === "Active" ? "bg-emerald-500/20 text-emerald-400" : "bg-muted text-muted-foreground"}`}>{phase.status}</span>
	                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "Items" && (
          previewCards.length === 0 ? (
            <div className="text-center py-12 bg-card border border-border rounded-2xl">
              <p className="text-sm text-foreground mb-1">No preview items yet</p>
              <p className="text-xs text-muted-foreground">Preview assets will appear after the collection is prepared.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
              {previewCards.map((item) => (
                <div key={item.key} className="overflow-hidden rounded-2xl border border-border bg-card">
                  <div className="aspect-square overflow-hidden">
                    <ImageWithFallback src={item.image ?? undefined} alt={item.title} className="h-full w-full object-cover" />
                  </div>
                  <div className="p-3">
                    <div className="truncate text-xs text-foreground">{item.title}</div>
                    <div className="text-[10px] text-muted-foreground">{item.subtitle}</div>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {tab === "Stickers" && (
          collection.stickerTemplate?.assets.length ? (
            <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
              {collection.stickerTemplate.assets.map((asset) => (
                <div key={asset.id} className="overflow-hidden rounded-2xl border border-border bg-card">
                  <div className="aspect-square overflow-hidden bg-secondary flex items-center justify-center">
                    {asset.previewUrl ? (
                      <img src={asset.previewUrl} alt={asset.title ?? "Sticker preview"} className="h-full w-full object-cover" />
                    ) : (
                      <div className="text-center text-[11px] text-muted-foreground">
                        <Sticker className="w-5 h-5 mx-auto mb-1" />
                        {asset.format.toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="p-3">
                    <div className="flex items-center gap-2 mb-1">
                      <div className="truncate text-xs text-foreground">{asset.title ?? "Untitled sticker"}</div>
                      <span className={`rounded-full px-2 py-0.5 text-[9px] ${asset.validationStatus === "valid" ? "bg-emerald-500/15 text-emerald-400" : "bg-secondary text-muted-foreground"}`}>
                        {asset.validationStatus}
                      </span>
                    </div>
                    <div className="text-[10px] text-muted-foreground">{asset.emojiList.join(" ") || "Emoji required before publish"}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-12 bg-card border border-border rounded-2xl">
              <p className="text-sm text-foreground mb-1">No sticker previews yet</p>
              <p className="text-xs text-muted-foreground">Sticker pack previews will appear after the template is attached.</p>
            </div>
          )
        )}

        {tab === "Activity" && (
          <div className="space-y-2">
            {collection.recentMints.length === 0 ? (
              <div className="text-center py-12 bg-card border border-border rounded-2xl">
                <p className="text-sm text-foreground mb-1">No mint activity yet</p>
                <p className="text-xs text-muted-foreground">The first wallet to mint will appear here.</p>
              </div>
            ) : (
              collection.recentMints.map((mint, index) => (
	                <div key={`${mint.wallet}-${mint.id}-${index}`} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-2xl border border-border bg-card p-3 text-xs">
	                  <span className="truncate text-foreground font-mono">{mint.wallet}</span>
	                  <span className="text-emerald-400">{mint.id}</span>
	                  <span className="text-muted-foreground">{mint.time}</span>
	                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
