import {
  Camera, Send, RefreshCw, Flame, PlusCircle, ListChecks, Eye,
  BarChart3, Settings, Code, ChevronRight
} from "lucide-react";

const TOOLS = [
  { name: "Snapshot Holders", desc: "Export holder addresses", icon: Camera, status: "Live" },
  { name: "Airdrop NFTs", desc: "Send to multiple wallets", icon: Send, status: "Live" },
  { name: "Update Metadata", desc: "Modify collection data", icon: RefreshCw, status: "Live" },
  { name: "Burn NFTs", desc: "Remove tokens permanently", icon: Flame, status: "Beta" },
  { name: "Mint Single NFT", desc: "Create individual tokens", icon: PlusCircle, status: "Live" },
  { name: "Allowlist Manager", desc: "Manage presale lists", icon: ListChecks, status: "Live" },
  { name: "Reveal Manager", desc: "Control metadata reveal", icon: Eye, status: "Live" },
  { name: "Analytics", desc: "Track mint performance", icon: BarChart3, status: "Live" },
  { name: "Royalty Setup", desc: "Configure royalties", icon: Settings, status: "Beta" },
  { name: "Embed Widget", desc: "Add mint to your site", icon: Code, status: "Soon" },
];

const statusColors: Record<string, string> = {
  Live: "bg-emerald-500/20 text-emerald-400",
  Beta: "bg-amber-500/20 text-amber-400",
  Soon: "bg-muted text-muted-foreground",
};

export function ToolsPage() {
  return (
    <div className="px-4 pt-4">
      <h1 className="text-lg text-foreground mb-1">Tools</h1>
      <p className="text-xs text-muted-foreground mb-5">Utilities for your OnMint collections and launches</p>

      <div className="space-y-2">
        {TOOLS.map(t => (
          <button key={t.name} disabled={t.status === "Soon"} className="flex w-full min-w-0 items-center gap-3 rounded-2xl border border-border bg-card p-3.5 text-left active:border-primary/20 disabled:opacity-50">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
              <t.icon className="w-4.5 h-4.5 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-sm text-foreground">{t.name}</span>
                <span className={`shrink-0 text-[9px] px-1.5 py-0.5 rounded-full ${statusColors[t.status]}`}>{t.status}</span>
              </div>
              <div className="text-[11px] text-muted-foreground">{t.desc}</div>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </button>
        ))}
      </div>
    </div>
  );
}
