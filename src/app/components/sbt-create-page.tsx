import { useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, BadgeAlert } from "lucide-react";
import { api, type CollectionConfig } from "../lib/api";
import { CollectionDetailsFields, createInitialCollectionConfig } from "./collection-config-editors";

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected error";
}

export function SbtCreatePage() {
  const [draft, setDraft] = useState<CollectionConfig>(() => ({
    ...createInitialCollectionConfig("upload"),
    name: "Proof Pass",
    symbol: "SBT",
    priceTon: 0,
    totalSupply: 1,
    maxPerWallet: 1,
    description: "Experimental proof-style collectible. Non-transferable execution is not connected on-chain yet.",
  }));
  const [claimRules, setClaimRules] = useState("Example: issue to wallets that complete a private allowlist or event check.");
  const [submitting, setSubmitting] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleCreate = async () => {
    setSubmitting(true);
    setError(null);

    try {
      const response = await api.createCollection({
        mode: "upload",
        kind: "sbt",
        executionMode: "simulation",
        name: draft.name,
        symbol: draft.symbol,
        description: `${draft.description}\n\nClaim rules placeholder:\n${claimRules}`,
        priceTon: 0,
        totalSupply: draft.totalSupply,
        royaltyPercent: draft.royaltyPercent,
        maxPerWallet: 1,
        websiteUrl: draft.websiteUrl,
        telegramUrl: draft.telegramUrl,
        traits: [],
        allowlistSegments: draft.allowlistSegments,
        salePhases: draft.salePhases,
        publishOnCreate: false,
        options: draft.options,
      });

      setCreatedId(response.collection.id);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setSubmitting(false);
    }
  };

  if (createdId) {
    return (
      <div className="px-4 pt-4 pb-6">
        <button onClick={() => navigate("/create")} className="flex items-center gap-1 text-xs text-muted-foreground active:text-foreground mb-4">
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
        <div className="rounded-3xl border border-border bg-card p-5">
          <div className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] text-amber-300 mb-3">
            <BadgeAlert className="w-3 h-3" /> Experimental
          </div>
          <h1 className="text-lg text-foreground mb-1">SBT draft created</h1>
          <p className="text-xs text-muted-foreground mb-4">The collection was created as a draft shell in simulation mode. Real non-transferable on-chain execution is still not connected.</p>
          <div className="grid gap-2 min-[380px]:grid-cols-2">
            <button onClick={() => navigate(`/manage/${createdId}`)} className="rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground">
              Open Manage
            </button>
            <button onClick={() => navigate(`/collection/${createdId}`)} className="rounded-2xl border border-border px-4 py-3 text-sm text-foreground">
              Open Collection
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 pt-4 pb-6">
      <button onClick={() => navigate("/create")} className="flex items-center gap-1 text-xs text-muted-foreground active:text-foreground mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back
      </button>

      <div className="mb-4">
        <div className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] text-amber-300 mb-3">
          <BadgeAlert className="w-3 h-3" /> Experimental SBT
        </div>
        <h1 className="text-lg text-foreground mb-1">Create SBT</h1>
        <p className="text-xs text-muted-foreground">This iteration creates a proof-style draft shell only. Do not present it as a production non-transferable contract.</p>
      </div>

      <div className="space-y-4">
        <CollectionDetailsFields draft={draft} onChange={setDraft} />

        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="text-sm text-foreground mb-1">Claim rules placeholder</div>
          <p className="text-[11px] text-muted-foreground mb-3">Use this to capture issuance logic until a real on-chain SBT execution path exists.</p>
          <textarea
            value={claimRules}
            onChange={(event) => setClaimRules(event.target.value)}
            rows={4}
            className="w-full rounded-2xl border border-border bg-input-background px-3.5 py-3 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary resize-none"
            placeholder="Describe who should be eligible for this proof collectible."
          />
          <div className="mt-3 rounded-2xl bg-secondary p-3 text-[11px] text-muted-foreground">
            <div className="text-foreground mb-1">Current limitations</div>
            Non-transferable behavior, revoke rules and on-chain ownership enforcement are not implemented yet. This draft stays in simulation mode.
          </div>
        </div>

        {error && <p className="text-[10px] text-destructive">{error}</p>}

        <button
          onClick={() => void handleCreate()}
          disabled={submitting || !draft.name.trim()}
          className="w-full rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground disabled:opacity-60 inline-flex items-center justify-center gap-2"
        >
          {submitting ? "Creating..." : "Create SBT Draft"} <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
