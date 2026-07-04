import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ImageWithFallback } from "./figma/ImageWithFallback";
import { BarChart3, Layers, Zap, DollarSign, PlusCircle, Inbox, ChevronRight, Rocket, Wrench } from "lucide-react";
import { api, type DashboardCollection, type DashboardStat } from "../lib/api";

const statusColor: Record<string, string> = {
  Live: "bg-emerald-500/20 text-emerald-400",
  "Sold Out": "bg-red-500/20 text-red-400",
  Upcoming: "bg-amber-500/20 text-amber-400",
  Closed: "bg-muted text-muted-foreground",
  Draft: "bg-muted text-muted-foreground",
};

const statIcons = {
  Collections: Layers,
  Live: Zap,
  Minted: BarChart3,
  Revenue: DollarSign,
};

export function DashboardPage() {
  const [filter, setFilter] = useState("All");
  const [statsData, setStatsData] = useState<DashboardStat[]>([]);
  const [collections, setCollections] = useState<DashboardCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    setLoading(true);
    api.getDashboard()
      .then((payload) => {
        if (!cancelled) {
          setStatsData(payload.stats);
          setCollections(payload.collections);
          setError(null);
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          setError(requestError instanceof Error ? requestError.message : "Failed to load dashboard");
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
  }, []);

  const filtered = collections.filter(collection => filter === "All" || collection.status === filter);

  return (
    <div className="px-4 pt-4">
      <div className="mb-5 rounded-[28px] border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] text-primary">
            <Rocket className="h-3 w-3" />
            Creator control room
          </div>
          <Link to="/create/nft" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary active:bg-primary/80">
            <PlusCircle className="h-4 w-4 text-primary-foreground" />
          </Link>
        </div>
        <h1 className="mb-1 text-xl text-foreground">Creator dashboard</h1>
        <p className="mb-4 text-xs leading-5 text-muted-foreground">Track drops, open mint pages, and keep launch settings in one place.</p>
        <div className="grid grid-cols-2 gap-2">
          <Link to="/create/nft" className="flex items-center justify-center gap-1.5 rounded-2xl bg-primary py-2.5 text-xs text-primary-foreground active:bg-primary/80">
            <Rocket className="h-3.5 w-3.5" />
            New TON drop
          </Link>
          <Link to="/tools" className="flex items-center justify-center gap-1.5 rounded-2xl border border-border bg-secondary py-2.5 text-xs text-foreground active:bg-secondary/70">
            <Wrench className="h-3.5 w-3.5" />
            Tools
          </Link>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-2 min-[380px]:grid-cols-4">
        {statsData.map(stat => {
          const StatIcon = statIcons[stat.label as keyof typeof statIcons] ?? Layers;

          return (
            <div key={stat.label} className="bg-card border border-border rounded-xl p-2.5 text-center">
              <StatIcon className={`w-4 h-4 ${stat.color} mx-auto mb-1`} />
              <div className="text-sm text-foreground">{stat.value}</div>
              <div className="text-[9px] text-muted-foreground">{stat.label}</div>
            </div>
          );
        })}
      </div>
      {error && <p className="text-[10px] text-destructive mb-3">{error}</p>}

      <div className="flex gap-2 mb-4 overflow-x-auto scrollbar-hide">
        {["All", "Live", "Upcoming", "Closed", "Sold Out"].map(status => (
          <button key={status} onClick={() => setFilter(status)} className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap ${filter === status ? "bg-primary/20 text-primary" : "bg-secondary text-muted-foreground"}`}>
            {status}
          </button>
        ))}
      </div>

      {loading && filtered.length === 0 ? (
        <div className="text-center py-16">
          <p className="text-sm text-foreground mb-1">Loading dashboard...</p>
          <p className="text-xs text-muted-foreground">Fetching collection data</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16">
          <Inbox className="w-10 h-10 text-muted-foreground/20 mx-auto mb-3" />
          <p className="text-sm text-foreground mb-1">No drops yet</p>
          <p className="text-xs text-muted-foreground mb-4">Create your first TON mint page.</p>
          <Link to="/create/nft" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs">
            <PlusCircle className="w-3.5 h-3.5" /> Create Drop
          </Link>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(collection => {
            const progress = collection.total > 0 ? (collection.minted / collection.total) * 100 : 0;

            return (
              <Link key={collection.id} to={`/manage/${collection.id}`} className="flex items-center gap-3 p-3 bg-card border border-border rounded-2xl active:border-primary/20">
                <ImageWithFallback src={collection.img} alt={collection.name} className="w-12 h-12 rounded-xl object-cover shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="text-sm text-foreground truncate">{collection.name}</span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${statusColor[collection.status] ?? "bg-muted text-muted-foreground"}`}>{collection.status}</span>
                    {collection.executionMode === "simulation" && <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">Demo</span>}
                  </div>
                  <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
                    <span className="shrink-0">{collection.minted.toLocaleString()}/{collection.total.toLocaleString()}</span>
                    <span className="truncate">{collection.revenue}</span>
                  </div>
                  <div className="w-full h-1 rounded-full bg-secondary mt-1.5">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
