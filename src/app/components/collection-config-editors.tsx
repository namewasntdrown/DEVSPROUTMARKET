import { useEffect, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Plus, Shield, Trash2 } from "lucide-react";
import type { AllowlistEntry, AllowlistSegment, CollectionConfig, SalePhase, TraitGroup, TraitVariant } from "../lib/api";

function createId(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function toDateTimeLocalValue(value: string | null) {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  const hours = `${date.getHours()}`.padStart(2, "0");
  const minutes = `${date.getMinutes()}`.padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function fromDateTimeLocalValue(value: string) {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseNumericInput(value: string, fallback = 0) {
  const parsed = Number(String(value).replace(",", "."));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function buildAllowlistTextarea(entries: AllowlistEntry[]) {
  return entries.map((entry) => `${entry.address},${entry.limit}`).join("\n");
}

function parseAllowlistTextarea(value: string): AllowlistEntry[] {
  const entries = value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [address, rawLimit] = line.split(",").map((part) => part.trim());

      return {
        address,
        limit: Math.max(1, parseNumericInput(rawLimit || "1", 1)),
      };
    })
    .filter((entry) => entry.address);
  const dedupedEntries = new Map<string, AllowlistEntry>();

  for (const entry of entries) {
    const existing = dedupedEntries.get(entry.address);

    if (!existing || existing.limit < entry.limit) {
      dedupedEntries.set(entry.address, entry);
    }
  }

  return [...dedupedEntries.values()];
}

export function createEmptyTraitVariant(): TraitVariant {
  return {
    id: createId("variant"),
    name: "",
    value: "",
    weight: 1,
    imageUrl: null,
  };
}

export function createEmptyTraitGroup(): TraitGroup {
  return {
    id: createId("trait"),
    name: "",
    required: false,
    variants: [createEmptyTraitVariant()],
  };
}

export function createEmptyAllowlistSegment(): AllowlistSegment {
  return {
    id: createId("segment"),
    name: "",
    entries: [],
  };
}

export function createEmptySalePhase(defaults?: Partial<SalePhase>): SalePhase {
  const startAt = defaults?.startsAt ?? new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const endAt = defaults?.endsAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  return {
    id: defaults?.id ?? createId("phase"),
    name: defaults?.name ?? "Public Sale",
    status: defaults?.status ?? "Upcoming",
    access: defaults?.access ?? "public",
    allowlistSegmentIds: defaults?.allowlistSegmentIds ?? [],
    price: defaults?.price ?? "0 TON",
    priceTon: defaults?.priceTon ?? 0,
    minted: defaults?.minted ?? 0,
    walletLimit: defaults?.walletLimit ?? 3,
    supplyCap: defaults?.supplyCap ?? null,
    startsAt: startAt,
    endsAt: endAt,
  };
}

export function createInitialCollectionConfig(mode: "generate" | "upload"): CollectionConfig {
  const basePriceTon = mode === "upload" ? 1.5 : 2.5;

  return {
    mode,
    name: "",
    symbol: "",
    description: "",
    priceTon: basePriceTon,
    totalSupply: mode === "upload" ? 1000 : 5000,
    royaltyPercent: 5,
    maxPerWallet: 3,
    websiteUrl: null,
    telegramUrl: null,
    options: {
      blindMint: false,
      revealLater: false,
      galleryMint: false,
    },
    traits: mode === "generate" ? [createEmptyTraitGroup()] : [],
    allowlistSegments: [],
    salePhases: [
      createEmptySalePhase({
        name: mode === "upload" ? "Launch Sale" : "Public Sale",
        priceTon: basePriceTon,
        price: `${basePriceTon} TON`,
      }),
    ],
    updatedAt: null,
  };
}

function SectionCard(props: { title: string; hint?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="bg-card border border-border rounded-2xl p-4">
      <div className="mb-3 flex flex-col gap-3 min-[380px]:flex-row min-[380px]:items-start min-[380px]:justify-between">
        <div>
          <h3 className="text-sm text-foreground">{props.title}</h3>
          {props.hint && <p className="text-[11px] text-muted-foreground mt-0.5">{props.hint}</p>}
        </div>
        {props.action}
      </div>
      {props.children}
    </div>
  );
}

function FieldLabel(props: { children: ReactNode }) {
  return <label className="text-[11px] text-muted-foreground mb-1 block">{props.children}</label>;
}

function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`w-full px-3.5 py-2.5 bg-input-background border border-border rounded-xl text-foreground text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary ${props.className ?? ""}`} />;
}

function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`w-full px-3.5 py-2.5 bg-input-background border border-border rounded-xl text-foreground text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary resize-none ${props.className ?? ""}`} />;
}

function CheckboxChip(props: { checked: boolean; label: string; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground bg-secondary px-3 py-2 rounded-xl cursor-pointer">
      <input type="checkbox" checked={props.checked} onChange={(event) => props.onChange(event.target.checked)} className="accent-primary w-3.5 h-3.5" />
      {props.label}
    </label>
  );
}

export function CollectionDetailsFields(props: {
  draft: CollectionConfig;
  onChange: (nextDraft: CollectionConfig) => void;
}) {
  const { draft, onChange } = props;

  return (
    <SectionCard title="Collection Details" hint="These fields become the published storefront metadata after publish.">
      <div className="space-y-3.5">
        <div>
          <FieldLabel>Collection Name</FieldLabel>
          <TextInput value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} placeholder="My Collection" />
        </div>
        <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
          <div>
            <FieldLabel>Symbol</FieldLabel>
            <TextInput value={draft.symbol} onChange={(event) => onChange({ ...draft, symbol: event.target.value.toUpperCase() })} placeholder="MYCOL" />
          </div>
          <div>
            <FieldLabel>Max Per Wallet</FieldLabel>
            <TextInput type="number" min="1" value={draft.maxPerWallet} onChange={(event) => onChange({ ...draft, maxPerWallet: Math.max(1, parseNumericInput(event.target.value, 1)) })} />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
          <div>
            <FieldLabel>Default Price (TON)</FieldLabel>
            <TextInput type="number" min="0" step="0.01" value={draft.priceTon} onChange={(event) => onChange({ ...draft, priceTon: Math.max(0, parseNumericInput(event.target.value, 0)) })} />
          </div>
          <div>
            <FieldLabel>Total Supply</FieldLabel>
            <TextInput type="number" min="1" value={draft.totalSupply} onChange={(event) => onChange({ ...draft, totalSupply: Math.max(1, parseNumericInput(event.target.value, 1)) })} />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
          <div>
            <FieldLabel>Royalty %</FieldLabel>
            <TextInput type="number" min="0" step="0.1" value={draft.royaltyPercent} onChange={(event) => onChange({ ...draft, royaltyPercent: Math.max(0, parseNumericInput(event.target.value, 0)) })} />
          </div>
          <div>
            <FieldLabel>Mode</FieldLabel>
            <div className="px-3.5 py-2.5 bg-secondary border border-border rounded-xl text-sm text-foreground capitalize">{draft.mode}</div>
          </div>
        </div>
        <div>
          <FieldLabel>Description</FieldLabel>
          <TextArea value={draft.description} onChange={(event) => onChange({ ...draft, description: event.target.value })} rows={3} placeholder="Describe the collection and utility." />
        </div>
        <div className="grid grid-cols-1 gap-3">
          <div>
            <FieldLabel>Website URL</FieldLabel>
            <TextInput value={draft.websiteUrl ?? ""} onChange={(event) => onChange({ ...draft, websiteUrl: event.target.value || null })} placeholder="https://collection.ton" />
          </div>
          <div>
            <FieldLabel>Telegram URL</FieldLabel>
            <TextInput value={draft.telegramUrl ?? ""} onChange={(event) => onChange({ ...draft, telegramUrl: event.target.value || null })} placeholder="https://t.me/collection" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <CheckboxChip checked={draft.options.blindMint} label="Blind Mint" onChange={(checked) => onChange({ ...draft, options: { ...draft.options, blindMint: checked } })} />
          <CheckboxChip checked={draft.options.revealLater} label="Reveal Later" onChange={(checked) => onChange({ ...draft, options: { ...draft.options, revealLater: checked } })} />
          <CheckboxChip checked={draft.options.galleryMint} label="Gallery Mint" onChange={(checked) => onChange({ ...draft, options: { ...draft.options, galleryMint: checked } })} />
        </div>
      </div>
    </SectionCard>
  );
}

export function TraitGroupsEditor(props: {
  traits: TraitGroup[];
  onChange: (traits: TraitGroup[]) => void;
  optional?: boolean;
}) {
  const { traits, onChange, optional = false } = props;

  return (
    <SectionCard
      title="Traits"
      hint={optional ? "Optional for upload flows. Keep empty if metadata already exists." : "Define trait groups and weighted variants for the generator."}
      action={
        <button
          onClick={() => onChange([...traits, createEmptyTraitGroup()])}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary text-primary-foreground text-xs"
        >
          <Plus className="w-3.5 h-3.5" /> Add Group
        </button>
      }
    >
      <div className="space-y-3">
        {traits.length === 0 && (
          <div className="rounded-xl bg-secondary border border-border px-3.5 py-3 text-xs text-muted-foreground">
            No trait groups yet.
          </div>
        )}
        {traits.map((group, groupIndex) => (
          <div key={group.id} className="rounded-2xl border border-border bg-secondary/40 p-3.5 space-y-3">
	            <div className="flex flex-col gap-2 min-[380px]:flex-row min-[380px]:items-center">
	              <div className="flex-1">
                <FieldLabel>Trait Group</FieldLabel>
                <TextInput
                  value={group.name}
                  onChange={(event) => {
                    const nextTraits = [...traits];
                    nextTraits[groupIndex] = { ...group, name: event.target.value };
                    onChange(nextTraits);
                  }}
                  placeholder="Background"
                />
              </div>
	              <button onClick={() => onChange(traits.filter((item) => item.id !== group.id))} className="self-end rounded-xl bg-card border border-border p-2 text-destructive min-[380px]:mt-6">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <CheckboxChip
              checked={group.required}
              label="Required group"
              onChange={(checked) => {
                const nextTraits = [...traits];
                nextTraits[groupIndex] = { ...group, required: checked };
                onChange(nextTraits);
              }}
            />
            <div className="space-y-2">
              {group.variants.map((variant, variantIndex) => (
                <div key={variant.id} className="rounded-xl border border-border bg-card p-3 space-y-2">
	                  <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
                    <div>
                      <FieldLabel>Variant</FieldLabel>
                      <TextInput
                        value={variant.name}
                        onChange={(event) => {
                          const nextTraits = [...traits];
                          const nextVariants = [...group.variants];
                          nextVariants[variantIndex] = { ...variant, name: event.target.value, value: event.target.value || variant.value };
                          nextTraits[groupIndex] = { ...group, variants: nextVariants };
                          onChange(nextTraits);
                        }}
                        placeholder="Blue"
                      />
                    </div>
                    <div>
                      <FieldLabel>Weight</FieldLabel>
                      <TextInput
                        type="number"
                        min="0"
                        step="0.1"
                        value={variant.weight}
                        onChange={(event) => {
                          const nextTraits = [...traits];
                          const nextVariants = [...group.variants];
                          nextVariants[variantIndex] = { ...variant, weight: Math.max(0, parseNumericInput(event.target.value, 0)) };
                          nextTraits[groupIndex] = { ...group, variants: nextVariants };
                          onChange(nextTraits);
                        }}
                      />
                    </div>
                  </div>
	                  <div className="grid grid-cols-1 items-end gap-2 min-[380px]:grid-cols-[1fr_auto]">
                    <div>
                      <FieldLabel>Variant Value</FieldLabel>
                      <TextInput
                        value={variant.value}
                        onChange={(event) => {
                          const nextTraits = [...traits];
                          const nextVariants = [...group.variants];
                          nextVariants[variantIndex] = { ...variant, value: event.target.value };
                          nextTraits[groupIndex] = { ...group, variants: nextVariants };
                          onChange(nextTraits);
                        }}
                        placeholder="blue"
                      />
                    </div>
                    <button
                      onClick={() => {
                        const nextTraits = [...traits];
                        const nextVariants = group.variants.filter((item) => item.id !== variant.id);
                        nextTraits[groupIndex] = { ...group, variants: nextVariants.length > 0 ? nextVariants : [createEmptyTraitVariant()] };
                        onChange(nextTraits);
                      }}
                      className="p-2 rounded-xl bg-secondary border border-border text-destructive"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              onClick={() => {
                const nextTraits = [...traits];
                nextTraits[groupIndex] = { ...group, variants: [...group.variants, createEmptyTraitVariant()] };
                onChange(nextTraits);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-card border border-border text-xs text-foreground"
            >
              <Plus className="w-3.5 h-3.5" /> Add Variant
            </button>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

export function AllowlistSegmentsEditor(props: {
  segments: AllowlistSegment[];
  onChange: (segments: AllowlistSegment[]) => void;
}) {
  const { segments, onChange } = props;
  const [segmentTexts, setSegmentTexts] = useState<Record<string, string>>({});

  useEffect(() => {
    setSegmentTexts((current) => {
      const nextTexts: Record<string, string> = {};

      for (const segment of segments) {
        nextTexts[segment.id] = current[segment.id] ?? buildAllowlistTextarea(segment.entries);
      }

      return nextTexts;
    });
  }, [segments]);

  return (
    <SectionCard
      title="Allowlist Segments"
      hint="Use named segments like OG, Partners or VIP. Phases can target one or multiple segments."
      action={
        <button
          onClick={() => onChange([...segments, createEmptyAllowlistSegment()])}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary text-primary-foreground text-xs"
        >
          <Plus className="w-3.5 h-3.5" /> Add Segment
        </button>
      }
    >
      <div className="space-y-3">
        {segments.length === 0 && (
          <div className="rounded-xl bg-secondary border border-border px-3.5 py-3 text-xs text-muted-foreground">
            No allowlist segments yet.
          </div>
        )}
        {segments.map((segment, segmentIndex) => (
          <div key={segment.id} className="rounded-2xl border border-border bg-secondary/40 p-3.5 space-y-3">
	            <div className="flex flex-col gap-2 min-[380px]:flex-row min-[380px]:items-center">
	              <div className="flex-1">
                <FieldLabel>Segment Name</FieldLabel>
                <TextInput
                  value={segment.name}
                  onChange={(event) => {
                    const nextSegments = [...segments];
                    nextSegments[segmentIndex] = { ...segment, name: event.target.value };
                    onChange(nextSegments);
                  }}
                  placeholder="OG Holders"
                />
              </div>
	              <button onClick={() => onChange(segments.filter((item) => item.id !== segment.id))} className="self-end rounded-xl bg-card border border-border p-2 text-destructive min-[380px]:mt-6">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <div>
              <FieldLabel>Entries</FieldLabel>
              <TextArea
                value={segmentTexts[segment.id] ?? buildAllowlistTextarea(segment.entries)}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  setSegmentTexts((current) => ({
                    ...current,
                    [segment.id]: nextValue,
                  }));
                }}
                onBlur={() => {
                  const parsedEntries = parseAllowlistTextarea(segmentTexts[segment.id] ?? buildAllowlistTextarea(segment.entries));
                  setSegmentTexts((current) => ({
                    ...current,
                    [segment.id]: buildAllowlistTextarea(parsedEntries),
                  }));
                  const nextSegments = [...segments];
                  nextSegments[segmentIndex] = {
                    ...segment,
                    entries: parsedEntries,
                  };
                  onChange(nextSegments);
                }}
                rows={5}
                className="font-mono text-xs"
                placeholder="EQC...,2"
              />
              <div className="mt-2 flex items-center gap-2 text-[10px] text-muted-foreground">
                <Shield className="w-3.5 h-3.5" />
                {segment.entries.length} wallet{segment.entries.length === 1 ? "" : "s"} in segment
              </div>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

export function SalePhasesEditor(props: {
  phases: SalePhase[];
  allowlistSegments: AllowlistSegment[];
  defaultPriceTon: number;
  defaultWalletLimit: number;
  onChange: (phases: SalePhase[]) => void;
}) {
  const { phases, allowlistSegments, defaultPriceTon, defaultWalletLimit, onChange } = props;

  return (
    <SectionCard
      title="Sale Phases"
      hint="Phases are evaluated by UTC schedule. They must not overlap."
      action={
        <button
          onClick={() => onChange([...phases, createEmptySalePhase({ priceTon: defaultPriceTon, walletLimit: defaultWalletLimit, price: `${defaultPriceTon} TON` })])}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary text-primary-foreground text-xs"
        >
          <Plus className="w-3.5 h-3.5" /> Add Phase
        </button>
      }
    >
      <div className="space-y-3">
        {phases.map((phase, phaseIndex) => (
          <div key={phase.id} className="rounded-2xl border border-border bg-secondary/40 p-3.5 space-y-3">
	            <div className="flex flex-col gap-2 min-[380px]:flex-row min-[380px]:items-center">
	              <div className="flex-1">
                <FieldLabel>Phase Name</FieldLabel>
                <TextInput
                  value={phase.name}
                  onChange={(event) => {
                    const nextPhases = [...phases];
                    nextPhases[phaseIndex] = { ...phase, name: event.target.value };
                    onChange(nextPhases);
                  }}
                  placeholder="Public Sale"
                />
              </div>
	              <button onClick={() => onChange(phases.filter((item) => item.id !== phase.id))} className="self-end rounded-xl bg-card border border-border p-2 text-destructive min-[380px]:mt-6">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
	            <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
              <div>
                <FieldLabel>Access</FieldLabel>
                <select
                  value={phase.access}
                  onChange={(event) => {
                    const nextAccess = event.target.value === "allowlist" ? "allowlist" : "public";
                    const nextPhases = [...phases];
                    nextPhases[phaseIndex] = {
                      ...phase,
                      access: nextAccess,
                      allowlistSegmentIds: nextAccess === "allowlist" ? phase.allowlistSegmentIds : [],
                    };
                    onChange(nextPhases);
                  }}
                  className="w-full px-3.5 py-2.5 bg-input-background border border-border rounded-xl text-foreground text-sm focus:outline-none focus:border-primary"
                >
                  <option value="public">Public</option>
                  <option value="allowlist">Allowlist</option>
                </select>
              </div>
              <div>
                <FieldLabel>Price (TON)</FieldLabel>
                <TextInput
                  type="number"
                  min="0"
                  step="0.01"
                  value={phase.priceTon}
                  onChange={(event) => {
                    const nextPhases = [...phases];
                    const priceTon = Math.max(0, parseNumericInput(event.target.value, 0));
                    nextPhases[phaseIndex] = { ...phase, priceTon, price: `${priceTon} TON` };
                    onChange(nextPhases);
                  }}
                />
              </div>
            </div>
	            <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
              <div>
                <FieldLabel>Wallet Limit</FieldLabel>
                <TextInput
                  type="number"
                  min="1"
                  value={phase.walletLimit ?? defaultWalletLimit}
                  onChange={(event) => {
                    const nextPhases = [...phases];
                    nextPhases[phaseIndex] = { ...phase, walletLimit: Math.max(1, parseNumericInput(event.target.value, 1)) };
                    onChange(nextPhases);
                  }}
                />
              </div>
              <div>
                <FieldLabel>Phase Supply Cap</FieldLabel>
                <TextInput
                  type="number"
                  min="1"
                  value={phase.supplyCap ?? ""}
                  onChange={(event) => {
                    const nextPhases = [...phases];
                    nextPhases[phaseIndex] = { ...phase, supplyCap: event.target.value ? Math.max(1, parseNumericInput(event.target.value, 1)) : null };
                    onChange(nextPhases);
                  }}
                  placeholder="Optional"
                />
              </div>
            </div>
	            <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
              <div>
                <FieldLabel>Starts At</FieldLabel>
                <TextInput
                  type="datetime-local"
                  value={toDateTimeLocalValue(phase.startsAt)}
                  onChange={(event) => {
                    const nextPhases = [...phases];
                    nextPhases[phaseIndex] = { ...phase, startsAt: fromDateTimeLocalValue(event.target.value) };
                    onChange(nextPhases);
                  }}
                />
              </div>
              <div>
                <FieldLabel>Ends At</FieldLabel>
                <TextInput
                  type="datetime-local"
                  value={toDateTimeLocalValue(phase.endsAt)}
                  onChange={(event) => {
                    const nextPhases = [...phases];
                    nextPhases[phaseIndex] = { ...phase, endsAt: fromDateTimeLocalValue(event.target.value) };
                    onChange(nextPhases);
                  }}
                />
              </div>
            </div>
            {phase.access === "allowlist" && (
              <div className="rounded-xl border border-border bg-card p-3">
                <FieldLabel>Segment Access</FieldLabel>
                <div className="space-y-2">
                  {allowlistSegments.length === 0 && (
                    <div className="text-[11px] text-muted-foreground">Add at least one allowlist segment before publishing this phase.</div>
                  )}
                  {allowlistSegments.map((segment) => {
                    const checked = phase.allowlistSegmentIds.includes(segment.id);

                    return (
                      <label key={segment.id} className="flex min-w-0 items-center justify-between gap-3 rounded-xl bg-secondary px-3 py-2 cursor-pointer">
                        <div className="min-w-0">
                          <div className="truncate text-xs text-foreground">{segment.name || "Unnamed Segment"}</div>
                          <div className="text-[10px] text-muted-foreground">{segment.entries.length} wallets</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => {
                            const nextIds = event.target.checked
                              ? [...phase.allowlistSegmentIds, segment.id]
                              : phase.allowlistSegmentIds.filter((value) => value !== segment.id);
                            const nextPhases = [...phases];
                            nextPhases[phaseIndex] = { ...phase, allowlistSegmentIds: nextIds };
                            onChange(nextPhases);
                          }}
                          className="accent-primary w-4 h-4"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

export function CollectionConfigReview(props: { draft: CollectionConfig }) {
  const { draft } = props;
  const totalAllowlistWallets = draft.allowlistSegments.reduce((sum, segment) => sum + segment.entries.length, 0);

  return (
    <SectionCard title="Review Config" hint="This is the configuration that will be published to the live mint page.">
      <div className="mb-3 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
        {[
          { label: "Supply", value: draft.totalSupply.toLocaleString() },
          { label: "Base Price", value: `${draft.priceTon} TON` },
          { label: "Trait Groups", value: `${draft.traits.length}` },
          { label: "Allowlist Wallets", value: `${totalAllowlistWallets}` },
        ].map((item) => (
          <div key={item.label} className="rounded-xl bg-secondary border border-border px-3 py-3">
            <div className="text-sm text-foreground">{item.value}</div>
            <div className="text-[10px] text-muted-foreground">{item.label}</div>
          </div>
        ))}
      </div>
      <div className="space-y-2">
        {draft.salePhases.map((phase) => (
          <div key={phase.id} className="rounded-xl border border-border bg-secondary/40 px-3 py-3">
            <div className="flex flex-col gap-2 min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
              <div className="min-w-0">
                <div className="truncate text-xs text-foreground">{phase.name}</div>
                <div className="text-[10px] text-muted-foreground">
                  {phase.access === "allowlist" ? "Allowlist" : "Public"} · {phase.priceTon} TON
                </div>
              </div>
              <div className="text-[10px] text-muted-foreground min-[380px]:text-right">
                <div>{phase.walletLimit ?? draft.maxPerWallet} per wallet</div>
                <div>{phase.supplyCap ?? draft.totalSupply} phase cap</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
