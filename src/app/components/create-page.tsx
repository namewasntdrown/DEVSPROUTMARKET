import { Link } from "react-router";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ImageIcon,
  Layers,
  Rocket,
  Shield,
  Sparkles,
  Sticker,
  Upload,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";

type LaunchAction = {
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  tone: "primary" | "cyan" | "amber" | "emerald" | "muted";
  badge?: string;
  cta?: string;
  features?: string[];
};

const toneClasses: Record<LaunchAction["tone"], { icon: string; border: string; text: string; bg: string }> = {
  primary: {
    icon: "bg-primary/10 text-primary",
    border: "active:border-primary/35",
    text: "text-primary",
    bg: "bg-primary/10",
  },
  cyan: {
    icon: "bg-cyan-500/10 text-cyan-400",
    border: "active:border-cyan-500/35",
    text: "text-cyan-400",
    bg: "bg-cyan-500/10",
  },
  amber: {
    icon: "bg-amber-500/10 text-amber-400",
    border: "active:border-amber-500/35",
    text: "text-amber-400",
    bg: "bg-amber-500/10",
  },
  emerald: {
    icon: "bg-emerald-500/10 text-emerald-400",
    border: "active:border-emerald-500/35",
    text: "text-emerald-400",
    bg: "bg-emerald-500/10",
  },
  muted: {
    icon: "bg-secondary text-muted-foreground",
    border: "active:border-border",
    text: "text-muted-foreground",
    bg: "bg-secondary",
  },
};

const primaryActions: LaunchAction[] = [
  {
    title: "New Collection",
    description: "Upload finished images and metadata, validate the archive, then launch a clean TON mint page.",
    href: "/create/nft/upload",
    icon: Upload,
    tone: "cyan",
    badge: "Ready assets",
    cta: "Upload collection",
    features: ["Images + metadata ZIP", "Mint page preview", "TON contract deploy"],
  },
  {
    title: "Generate Collection",
    description: "Build a trait-based collection, preview rarity, and publish sale phases from one flow.",
    href: "/create/nft/generate",
    icon: Layers,
    tone: "primary",
    badge: "Traits",
    cta: "Generate drop",
    features: ["Trait folders", "Rarity rules", "Allowlist + public sale"],
  },
  {
    title: "Sticker Pack Mint",
    description: "Create or import Telegram-ready animated packs and sell claims through the launchpad.",
    href: "/create/stickers",
    icon: Sticker,
    tone: "emerald",
    badge: "Telegram",
    cta: "Create pack",
    features: ["TGS / WEBM packs", "Pack claim page", "Creator dashboard"],
  },
];

const secondaryActions: LaunchAction[] = [
  {
    title: "SBT",
    description: "Issue experimental proof-style collectibles.",
    href: "/create/sbt",
    icon: ImageIcon,
    tone: "amber",
  },
  {
    title: "Manage launches",
    description: "Edit phases, allowlists, analytics, and published drops.",
    href: "/dashboard",
    icon: BarChart3,
    tone: "primary",
  },
  {
    title: "Launch tools",
    description: "Snapshots, airdrops, metadata, reveal, and utilities.",
    href: "/tools",
    icon: WandSparkles,
    tone: "muted",
  },
];

function PrimaryActionCard({ action }: { action: LaunchAction }) {
  const tone = toneClasses[action.tone];
  const Icon = action.icon;

  return (
    <Link to={action.href} className={`flex min-w-0 gap-3 overflow-hidden rounded-[26px] border border-border bg-card p-3 ${tone.border}`}>
      <div className="relative h-[112px] w-[104px] shrink-0 overflow-hidden rounded-[22px] border border-border bg-secondary/35">
        <div className="absolute -right-5 -top-5 h-16 w-16 rounded-full bg-background/60 blur-sm" />
        <div className={`absolute bottom-3 left-3 h-10 w-16 rounded-full ${tone.bg}`} />
        <div className={`absolute left-4 top-4 flex h-12 w-12 items-center justify-center rounded-2xl ${tone.icon}`}>
          <Icon className="h-5 w-5" />
        </div>
        <div className="absolute bottom-4 right-3 grid grid-cols-3 gap-1">
          {[0, 1, 2].map((item) => (
            <div key={item} className={`h-3.5 w-3.5 rounded ${tone.bg}`} />
          ))}
        </div>
        <div className={`absolute left-4 top-[72px] h-1.5 w-10 rounded-full ${tone.bg}`} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col py-1">
        <div className="mb-2 flex items-center justify-between gap-2">
          {action.badge && (
            <span className={`truncate rounded-full px-2 py-0.5 text-[10px] ${tone.bg} ${tone.text}`}>
              {action.badge}
            </span>
          )}
          <ArrowRight className={`h-4 w-4 shrink-0 ${tone.text}`} />
        </div>
        <div className="mb-1 text-base leading-tight text-foreground">{action.title}</div>
        <div className="line-clamp-3 text-[11px] leading-relaxed text-muted-foreground">{action.description}</div>
        <div className="mt-auto pt-3 text-[11px]">
          <span className={tone.text}>{action.cta ?? "Start setup"}</span>
        </div>
      </div>
    </Link>
  );
}

function SecondaryActionCard({ action }: { action: LaunchAction }) {
  const tone = toneClasses[action.tone];
  const Icon = action.icon;

  return (
    <Link to={action.href} className={`flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-card p-3.5 ${tone.border}`}>
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone.icon}`}>
        <Icon className="h-4.5 w-4.5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs text-foreground">{action.title}</div>
        <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-muted-foreground">{action.description}</div>
      </div>
      <ArrowRight className={`h-4 w-4 shrink-0 ${tone.text}`} />
    </Link>
  );
}

export function CreatePage() {
  return (
    <div className="px-4 pt-4 pb-24">
      <div className="mb-5 rounded-[30px] border border-border bg-card p-4">
        <div className="mb-3 inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] text-primary">
          <Rocket className="h-3 w-3" /> Launchpad
        </div>
        <h1 className="mb-1 text-xl text-foreground">Create a TON launch</h1>
        <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
          Choose one clear path, prepare the art, then publish a mint page with wallet payments, sale phases, and creator controls.
        </p>
      </div>

      <div className="mb-5 grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-border bg-secondary/50 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <Shield className="h-3 w-3 text-emerald-400" /> Pay
          </div>
          <div className="text-xs text-foreground">TON wallet</div>
        </div>
        <div className="rounded-2xl border border-border bg-secondary/50 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <Sparkles className="h-3 w-3 text-primary" /> Sale
          </div>
          <div className="text-xs text-foreground">Phases</div>
        </div>
        <div className="rounded-2xl border border-border bg-secondary/50 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <Rocket className="h-3 w-3 text-cyan-400" /> NFT
          </div>
          <div className="text-xs text-foreground">Deploy</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {primaryActions.map((action) => (
          <PrimaryActionCard key={action.title} action={action} />
        ))}
      </div>

      <div className="mt-5 rounded-3xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm text-foreground">Launch checklist</div>
            <div className="text-[11px] text-muted-foreground">What the platform handles after setup.</div>
          </div>
          <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-400">TON-ready</span>
        </div>
        <div className="grid grid-cols-1 gap-2">
          {["Mint page and previews", "Allowlist and public sale phases", "Wallet deploy and on-chain fulfillment"].map((item) => (
            <div key={item} className="flex items-center gap-2 rounded-2xl bg-secondary/60 p-2.5 text-[11px] text-muted-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="min-w-0">{item}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6 mb-3 flex items-center justify-between">
        <div>
          <div className="text-sm text-foreground">Operations</div>
          <div className="text-[11px] text-muted-foreground">Manage launches, tools, and experimental modes.</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2">
        {secondaryActions.map((action) => (
          <SecondaryActionCard key={action.title} action={action} />
        ))}
      </div>
    </div>
  );
}
