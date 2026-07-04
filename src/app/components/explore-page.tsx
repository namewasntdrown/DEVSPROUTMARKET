import { useDeferredValue, useEffect, useState } from "react";
import { ImageWithFallback } from "./figma/ImageWithFallback";
import { Search, X, Flame, Clock, Rocket, Layers, ArrowRight, Compass } from "lucide-react";
import { api, type CollectionCard } from "../lib/api";
import { scheduleRoutePrefetch, swallowPrefetchError } from "../lib/route-prefetch";
import { PrefetchLink } from "./prefetch-link";

const statusColor: Record<string, string> = {
  Live: "bg-emerald-500/20 text-emerald-400",
  "Sold Out": "bg-red-500/20 text-red-400",
  Upcoming: "bg-amber-500/20 text-amber-400",
  Closed: "bg-muted text-muted-foreground",
};

const statuses = ["All", "Live", "Upcoming", "Closed", "Sold Out"];
const kinds = ["All", "NFTs", "Stickers", "SBT"];

function getKindBadge(collection: CollectionCard) {
  if (collection.kind === "sticker_pack") {
    return { label: "Sticker Pack", className: "bg-cyan-500/20 text-cyan-300" };
  }

  if (collection.kind === "sbt") {
    return { label: "SBT", className: "bg-amber-500/20 text-amber-300" };
  }

  return { label: "NFT", className: "bg-primary/20 text-primary" };
}

function matchesKind(collection: CollectionCard, kindFilter: string) {
  if (kindFilter === "All") {
    return true;
  }

  if (kindFilter === "NFTs") {
    return collection.kind === "nft";
  }

  if (kindFilter === "Stickers") {
    return collection.kind === "sticker_pack";
  }

  return collection.kind === "sbt";
}

function getCollectionSubmeta(collection: CollectionCard) {
  if (collection.kind === "sticker_pack") {
    return `${collection.stickerCount || 0} stickers${collection.stickerFormat ? ` · ${collection.stickerFormat.toUpperCase()}` : ""}`;
  }

  if (collection.kind === "sbt") {
    return collection.isExperimental ? "Experimental proof collectible" : "Proof collectible";
  }

  return collection.activePhase ?? collection.creator;
}

function getProgress(collection: CollectionCard) {
  return collection.total > 0 ? (collection.minted / collection.total) * 100 : 0;
}

function parseDurationToHours(value: string | null | undefined) {
  const normalized = String(value ?? "").toLowerCase();
  let totalMinutes = 0;
  let matched = false;

  for (const match of normalized.matchAll(/(\d+)\s*([dhm])/g)) {
    const amount = Number(match[1]);

    if (!Number.isFinite(amount)) {
      continue;
    }

    matched = true;

    if (match[2] === "d") {
      totalMinutes += amount * 24 * 60;
    } else if (match[2] === "h") {
      totalMinutes += amount * 60;
    } else if (match[2] === "m") {
      totalMinutes += amount;
    }
  }

  return matched ? totalMinutes / 60 : Number.POSITIVE_INFINITY;
}

function sortEndingSoon(collections: CollectionCard[]) {
  return [...collections].sort((left, right) => {
    const progressDifference = getProgress(right) - getProgress(left);

    if (progressDifference !== 0) {
      return progressDifference;
    }

    return parseDurationToHours(left.timeLeft) - parseDurationToHours(right.timeLeft);
  });
}

function getCollectionMeta(collection: CollectionCard) {
  if (collection.status === "Sold Out") {
    return `${collection.total.toLocaleString()} minted`;
  }

  if (collection.status === "Closed") {
    return "Mint closed";
  }

  return collection.timeLeft || "TBA";
}

function getCollectionAction(status: string) {
  if (status === "Upcoming") {
    return "View Drop";
  }

  if (status === "Sold Out") {
    return "View Archive";
  }

  if (status === "Closed") {
    return "View Collection";
  }

  return "Open Mint";
}

function CollectionRowCard({ collection }: { collection: CollectionCard }) {
  const progress = getProgress(collection);
  const kindBadge = getKindBadge(collection);

  return (
    <PrefetchLink
      to={`/collection/${collection.id}`}
      route="collection"
      prefetchData={() => api.prefetchCollection(collection.id)}
      className="flex items-center gap-3 p-3 bg-card border border-border rounded-2xl active:border-primary/30"
    >
      <ImageWithFallback src={collection.img} alt={collection.name} className="w-16 h-16 rounded-2xl object-cover shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 mb-1">
          <span className="text-sm text-foreground truncate">{collection.name}</span>
          <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${statusColor[collection.status] ?? "bg-muted text-muted-foreground"}`}>
            {collection.status}
          </span>
          <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${kindBadge.className}`}>{kindBadge.label}</span>
        </div>
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
          <span className="truncate">{getCollectionSubmeta(collection)}</span>
          <span className="shrink-0 text-primary">{collection.price}</span>
        </div>
        <div className="w-full h-1 rounded-full bg-secondary mb-1.5">
          <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span className="text-muted-foreground">{getCollectionMeta(collection)}</span>
          <span className="shrink-0 text-foreground">{collection.minted.toLocaleString()}/{collection.total.toLocaleString()}</span>
        </div>
      </div>
    </PrefetchLink>
  );
}

function CollectionGridCard({ collection, className = "" }: { collection: CollectionCard; className?: string }) {
  const progress = getProgress(collection);
  const kindBadge = getKindBadge(collection);

  return (
    <PrefetchLink
      to={`/collection/${collection.id}`}
      route="collection"
      prefetchData={() => api.prefetchCollection(collection.id)}
      className={`bg-card border border-border rounded-2xl overflow-hidden active:border-primary/30 ${className}`}
    >
      <div className="relative h-28 overflow-hidden">
        <ImageWithFallback src={collection.img} alt={collection.name} className="w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/20 to-transparent" />
        <div className="absolute top-2 left-2 flex gap-1.5">
          <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${statusColor[collection.status] ?? "bg-muted text-muted-foreground"}`}>
            {collection.status}
          </span>
          <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${kindBadge.className}`}>{kindBadge.label}</span>
        </div>
      </div>
      <div className="p-3">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span className="text-xs text-foreground truncate">{collection.name}</span>
              {collection.verified && <span className="text-primary text-[8px]">&#10003;</span>}
            </div>
            <div className="text-[10px] text-muted-foreground truncate">{collection.creator}</div>
          </div>
          <span className="text-[10px] text-primary shrink-0">{collection.price}</span>
        </div>
        <div className="w-full h-1 rounded-full bg-secondary mb-1.5">
          <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
        </div>
        <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
          <span className="min-w-0 truncate">{getCollectionSubmeta(collection)}</span>
          <span className="shrink-0 text-right">{getCollectionMeta(collection)}</span>
        </div>
        <div className="text-[10px] text-foreground">{getCollectionAction(collection.status)}</div>
      </div>
    </PrefetchLink>
  );
}

export function ExplorePage() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [kindFilter, setKindFilter] = useState("All");
  const [allCollections, setAllCollections] = useState<CollectionCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const deferredSearch = useDeferredValue(search);
  const normalizedSearch = deferredSearch.trim().toLowerCase();

  useEffect(() => {
    scheduleRoutePrefetch("collection");
  }, []);

  useEffect(() => {
    let cancelled = false;

    setLoading(true);
    api.listCollections("", "All")
      .then(({ items }) => {
        if (!cancelled) {
          setAllCollections(items);
          setError(null);
          if (items[0]) {
            void api.prefetchCollection(items[0].id).catch((prefetchError) => {
              swallowPrefetchError(prefetchError);
            });
          }
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          setError(requestError instanceof Error ? requestError.message : "Failed to load collections");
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

  const searchedCollections = allCollections.filter(collection => {
    if (!normalizedSearch) {
      return true;
    }

    const name = String(collection.name ?? "").toLowerCase();
    const creator = String(collection.creator ?? "").toLowerCase();

    return name.includes(normalizedSearch) || creator.includes(normalizedSearch);
  });

  const filteredCollections = searchedCollections.filter(collection => {
    return (statusFilter === "All" || collection.status === statusFilter) && matchesKind(collection, kindFilter);
  });

  const liveCollections = allCollections.filter(collection => collection.status === "Live");
  const upcomingCollections = allCollections.filter(collection => collection.status === "Upcoming");
  const closedCollections = allCollections.filter(collection => collection.status === "Closed");
  const soldOutCollections = allCollections.filter(collection => collection.status === "Sold Out");
  const endingSoonCollections = sortEndingSoon(liveCollections).slice(0, 3);
  const showSectionedView = !normalizedSearch && statusFilter === "All" && kindFilter === "All";

  return (
    <div className="px-4 pt-4 pb-6">
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-[10px] mb-3">
        <Compass className="w-2.5 h-2.5" /> Discovery Feed
      </div>
      <h1 className="text-lg text-foreground mb-1">Explore OnMint</h1>
      <p className="text-xs text-muted-foreground mb-4">Browse NFTs, sticker packs and SBT-style collectibles from one discovery feed.</p>

      <div className="grid grid-cols-2 gap-2 mb-4">
        {[
          { label: "Live", value: liveCollections.length.toString(), color: "text-emerald-400" },
          { label: "Upcoming", value: upcomingCollections.length.toString(), color: "text-amber-400" },
          { label: "Closed", value: closedCollections.length.toString(), color: "text-muted-foreground" },
          { label: "Sold Out", value: soldOutCollections.length.toString(), color: "text-red-400" },
        ].map(item => (
          <div key={item.label} className="bg-card border border-border rounded-2xl p-3 text-center">
            <div className={`text-sm ${item.color}`}>{item.value}</div>
            <div className="text-[9px] text-muted-foreground mt-0.5">{item.label}</div>
          </div>
        ))}
      </div>

      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <input
          value={search}
          onChange={event => setSearch(event.target.value)}
          placeholder="Search collections or creators..."
          className="w-full pl-9 pr-8 py-2.5 bg-secondary border border-border rounded-2xl text-foreground text-sm placeholder:text-muted-foreground focus:outline-none focus:border-primary"
        />
        {search && <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"><X className="w-4 h-4" /></button>}
      </div>

      <div className="flex gap-2 mb-3 overflow-x-auto pb-1 scrollbar-hide">
        {kinds.map(kind => (
          <button
            key={kind}
            onClick={() => setKindFilter(kind)}
            className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap transition-colors ${
              kindFilter === kind ? "bg-primary/20 text-primary" : "bg-secondary text-muted-foreground active:text-foreground"
            }`}
          >
            {kind}
          </button>
        ))}
      </div>

      <div className="flex gap-2 mb-4 overflow-x-auto pb-1 scrollbar-hide">
        {statuses.map(status => (
          <button
            key={status}
            onClick={() => setStatusFilter(status)}
            className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap transition-colors ${
              statusFilter === status ? "bg-primary/20 text-primary" : "bg-secondary text-muted-foreground active:text-foreground"
            }`}
          >
            {status}
          </button>
        ))}
      </div>

      {error && <p className="text-[10px] text-destructive mb-3">{error}</p>}
      {loading && allCollections.length === 0 ? (
        <div className="text-center py-16">
          <p className="text-sm text-foreground mb-1">Loading mint feed...</p>
          <p className="text-xs text-muted-foreground">Fetching live catalog data</p>
        </div>
      ) : allCollections.length === 0 ? (
        <div className="text-center py-16">
          <Layers className="w-10 h-10 text-muted-foreground/20 mx-auto mb-3" />
          <p className="text-sm text-foreground mb-1">No collections yet</p>
          <p className="text-xs text-muted-foreground">Live drops and upcoming launches will appear here.</p>
        </div>
      ) : showSectionedView ? (
        <div className="space-y-6">
          {liveCollections.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5 text-primary">
                  <Flame className="w-4 h-4" />
                  <h2 className="text-base text-foreground">Live Mint Feed</h2>
                </div>
                <button onClick={() => setStatusFilter("Live")} className="text-xs text-primary active:text-primary/70">
                  See Live
                </button>
              </div>
              <div className="space-y-2">
                {liveCollections.map(collection => (
                  <CollectionRowCard key={collection.id} collection={collection} />
                ))}
              </div>
            </section>
          )}

          {endingSoonCollections.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5 text-primary">
                  <Clock className="w-4 h-4" />
                  <h2 className="text-base text-foreground">Ending Soon</h2>
                </div>
                <button onClick={() => setStatusFilter("Live")} className="text-xs text-primary active:text-primary/70">
                  Live Queue
                </button>
              </div>
              <div className="space-y-2">
                {endingSoonCollections.map(collection => (
                  <CollectionRowCard key={collection.id} collection={collection} />
                ))}
              </div>
            </section>
          )}

          {upcomingCollections.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5 text-primary">
                  <Rocket className="w-4 h-4" />
                  <h2 className="text-base text-foreground">Upcoming Drops</h2>
                </div>
                <button onClick={() => setStatusFilter("Upcoming")} className="text-xs text-primary active:text-primary/70">
                  View All
                </button>
              </div>
              <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 snap-x snap-mandatory scrollbar-hide">
                {upcomingCollections.map(collection => (
                  <CollectionGridCard key={collection.id} collection={collection} className="w-[200px] shrink-0 snap-start min-[380px]:w-[220px]" />
                ))}
              </div>
            </section>
          )}

          {soldOutCollections.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5 text-primary">
                  <Layers className="w-4 h-4" />
                  <h2 className="text-base text-foreground">Sold Out Archive</h2>
                </div>
                <button onClick={() => setStatusFilter("Sold Out")} className="text-xs text-primary active:text-primary/70">
                  View Archive
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
                {soldOutCollections.map(collection => (
                  <CollectionGridCard key={collection.id} collection={collection} />
                ))}
              </div>
            </section>
          )}

          {closedCollections.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5 text-primary">
                  <Layers className="w-4 h-4" />
                  <h2 className="text-base text-foreground">Closed Drops</h2>
                </div>
                <button onClick={() => setStatusFilter("Closed")} className="text-xs text-primary active:text-primary/70">
                  View Closed
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
                {closedCollections.map(collection => (
                  <CollectionGridCard key={collection.id} collection={collection} />
                ))}
              </div>
            </section>
          )}
        </div>
      ) : filteredCollections.length === 0 ? (
        <div className="text-center py-16">
          <Search className="w-10 h-10 text-muted-foreground/20 mx-auto mb-3" />
          <p className="text-sm text-foreground mb-1">No collections found</p>
          <p className="text-xs text-muted-foreground">Try different filters or search terms</p>
        </div>
      ) : (
        <section>
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-base text-foreground">Filtered Results</h2>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {filteredCollections.length} collection{filteredCollections.length === 1 ? "" : "s"} in view
              </p>
            </div>
            {statusFilter !== "All" && (
              <button onClick={() => setStatusFilter("All")} className="inline-flex items-center gap-1 text-xs text-primary active:text-primary/70">
                Reset <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
            {filteredCollections.map(collection => (
              <CollectionGridCard key={collection.id} collection={collection} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
