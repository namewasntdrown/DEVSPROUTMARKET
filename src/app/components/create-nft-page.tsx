import { Link } from "react-router";
import { ArrowRight, CheckCircle2, Clock, Layers, Rocket, Upload, type LucideIcon } from "lucide-react";

const flowSteps = ["Assets", "Sale", "Access", "Preview", "Publish"];

type NftLaunchOption = {
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  badge: string;
  time: string;
  tone: "cyan" | "primary";
  bullets: string[];
};

const toneClasses: Record<NftLaunchOption["tone"], { icon: string; text: string; bg: string; active: string }> = {
  cyan: {
    icon: "bg-cyan-500/10 text-cyan-400",
    text: "text-cyan-400",
    bg: "bg-cyan-500/10",
    active: "active:border-cyan-500/35",
  },
  primary: {
    icon: "bg-primary/10 text-primary",
    text: "text-primary",
    bg: "bg-primary/10",
    active: "active:border-primary/35",
  },
};

const launchOptions: NftLaunchOption[] = [
  {
    title: "New Collection",
    description: "Upload finished images and metadata, validate the archive, then prepare the mint page.",
    href: "/create/nft/upload",
    icon: Upload,
    badge: "Best for ready art",
    time: "~10 min",
    tone: "cyan",
    bullets: ["Images and metadata ZIP", "Manifest validation", "Mint preview"],
  },
  {
    title: "Generate Collection",
    description: "Import trait layers, generate combinations, tune rarity, and publish a generated drop.",
    href: "/create/nft/generate",
    icon: Layers,
    badge: "Trait engine",
    time: "~20 min",
    tone: "primary",
    bullets: ["Trait ZIP import", "Rarity rules", "Preview before publish"],
  },
];

function LaunchOptionCard({ option }: { option: NftLaunchOption }) {
  const tone = toneClasses[option.tone];
  const Icon = option.icon;

  return (
    <Link to={option.href} className={`block rounded-[26px] border border-border bg-card p-4 ${tone.active}`}>
      <div className="mb-4 flex items-start gap-3">
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${tone.icon}`}>
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className={`truncate rounded-full px-2 py-0.5 text-[10px] ${tone.bg} ${tone.text}`}>{option.badge}</span>
            <ArrowRight className={`h-4 w-4 shrink-0 ${tone.text}`} />
          </div>
          <div className="text-base leading-tight text-foreground">{option.title}</div>
          <div className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{option.description}</div>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-1 gap-1.5 pl-[60px]">
        {option.bullets.map((bullet) => (
          <div key={bullet} className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
            <CheckCircle2 className={`h-3 w-3 shrink-0 ${tone.text}`} />
            <span className="min-w-0 truncate">{bullet}</span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between pl-[60px]">
        <span className={`text-[11px] ${tone.text}`}>Start setup</span>
        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Clock className="h-3 w-3" />
          {option.time}
        </span>
      </div>
    </Link>
  );
}

export function CreateNftPage() {
  return (
    <div className="px-4 pt-4 pb-6">
      <div className="mb-5 rounded-[30px] border border-border bg-card p-4">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] text-primary">
          <Rocket className="h-3 w-3" />
          NFT launchpad
        </div>
        <h1 className="mb-1 text-xl text-foreground">Create NFT collection</h1>
        <p className="mb-4 text-xs leading-5 text-muted-foreground">
          Start with ready artwork or generate a trait collection, then configure sale phases, allowlists, previews, and TON deploy.
        </p>
        <div className="grid grid-cols-5 gap-1.5">
          {flowSteps.map((item, index) => (
            <div key={item} className="min-w-0 rounded-xl bg-secondary px-1.5 py-2 text-center">
              <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-background text-[10px] text-foreground">{index + 1}</div>
              <div className="truncate text-[9px] text-muted-foreground">{item}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="mb-5 space-y-3">
        {launchOptions.map((option) => (
          <LaunchOptionCard key={option.title} option={option} />
        ))}
      </div>

      <div className="rounded-3xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm text-foreground">What is already wired</div>
            <div className="text-[11px] text-muted-foreground">The flow is ready for real TON launches.</div>
          </div>
          <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-400">Live</span>
        </div>
        <div className="grid grid-cols-1 gap-2">
          {["Archive import and trait generation", "Sale phases and allowlists", "TonConnect payments and NFT contract deploy"].map((item) => (
            <div key={item} className="flex items-center gap-2 rounded-2xl bg-secondary/60 p-2.5 text-[11px] text-muted-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="min-w-0">{item}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
