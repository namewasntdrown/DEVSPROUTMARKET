import { useEffect, useState } from "react";
import { ImageWithFallback } from "./figma/ImageWithFallback";
import {
  ArrowRight, Zap, Shield, Layers, Users, Code,
  Upload, Sparkles, ChevronDown, ChevronUp, Clock, Flame, Rocket, BadgeAlert, Sticker
} from "lucide-react";
import { api, type CollectionCard, type CompatibilityItem, type FaqItem, type HomeStat } from "../lib/api";
import { scheduleRoutePrefetch, swallowPrefetchError } from "../lib/route-prefetch";
import { PrefetchLink } from "./prefetch-link";

const statusColor: Record<string, string> = {
  Live: "bg-emerald-500/20 text-emerald-400",
  "Sold Out": "bg-red-500/20 text-red-400",
  Upcoming: "bg-amber-500/20 text-amber-400",
  Closed: "bg-muted text-muted-foreground",
};

const kindFilters = ["All", "NFTs", "Stickers", "SBT"];

const features = [
  { icon: Shield, title: "Verified Drops", desc: "Status, supply and pricing are visible before collectors mint." },
  { icon: Zap, title: "Sticker Claims", desc: "Sticker drops can unlock Telegram-ready pack copies after mint." },
  { icon: Clock, title: "Fresh Activity", desc: "Recent mints and fast-moving collections surface first." },
  { icon: Layers, title: "Clear Discovery", desc: "NFTs, sticker packs and SBT experiments stay separated by kind." },
  { icon: Users, title: "TON Wallets", desc: "Tonkeeper, MyTonWallet, Tonhub and Mini App flows." },
  { icon: Code, title: "Creator Tools", desc: "Create NFTs, stickers and proof-style drafts from one hub." },
];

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

function getCollectionSecondaryMeta(collection: CollectionCard) {
  if (collection.kind === "sticker_pack") {
    return `${collection.stickerCount || 0} stickers${collection.stickerFormat ? ` · ${collection.stickerFormat.toUpperCase()}` : ""}`;
  }

  if (collection.kind === "sbt") {
    return collection.isExperimental ? "Experimental proof collectible" : "Proof collectible";
  }

  return collection.activePhase ?? collection.status;
}

function getProgress(collection: CollectionCard) {
  return collection.total > 0 ? (collection.minted / collection.total) * 100 : 0;
}

function getCollectionMeta(collection: CollectionCard) {
  if (collection.status === "Sold Out") {
    return `${collection.total.toLocaleString()} minted`;
  }

  if (collection.status === "Closed") {
    return "Mint closed";
  }

  return collection.timeLeft;
}

function getCollectionCta(status: string) {
  if (status === "Upcoming") {
    return "View Drop";
  }

  if (status === "Sold Out") {
    return "View Collection";
  }

  if (status === "Closed") {
    return "View Collection";
  }

  return "Open Mint";
}

function CollectionRailCard({ collection }: { collection: CollectionCard }) {
  const progress = getProgress(collection);
  const kindBadge = getKindBadge(collection);

  return (
    <PrefetchLink
      to={`/collection/${collection.id}`}
      route="collection"
      prefetchData={() => api.prefetchCollection(collection.id)}
      className="w-[200px] shrink-0 snap-start overflow-hidden rounded-2xl border border-border bg-card active:border-primary/30 min-[380px]:w-[220px]"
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
              <span className="text-sm text-foreground truncate">{collection.name}</span>
              {collection.verified && <span className="text-primary text-[8px]">&#10003;</span>}
            </div>
            <div className="text-[11px] text-muted-foreground truncate">by {collection.creator}</div>
          </div>
          <span className="text-[11px] text-primary shrink-0">{collection.price}</span>
        </div>

        <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
          <span className="min-w-0 truncate">{getCollectionSecondaryMeta(collection)}</span>
          <span className="shrink-0 text-right">{getCollectionMeta(collection)}</span>
        </div>

        <div className="w-full h-1.5 rounded-full bg-secondary mb-1.5">
          <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
        </div>

        <div className="flex items-center justify-between text-[10px]">
          <span className="text-muted-foreground">{collection.minted.toLocaleString()}/{collection.total.toLocaleString()}</span>
          <span className="text-foreground">{getCollectionCta(collection.status)}</span>
        </div>
      </div>
    </PrefetchLink>
  );
}

function CollectionListItem({ collection }: { collection: CollectionCard }) {
  const progress = getProgress(collection);
  const kindBadge = getKindBadge(collection);

  return (
    <PrefetchLink
      to={`/collection/${collection.id}`}
      route="collection"
      prefetchData={() => api.prefetchCollection(collection.id)}
      className="flex items-center gap-3 p-3 bg-card border border-border rounded-2xl active:border-primary/20"
    >
      <ImageWithFallback src={collection.img} alt={collection.name} className="w-14 h-14 rounded-2xl object-cover shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 mb-1">
          <span className="text-sm text-foreground truncate">{collection.name}</span>
          <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${statusColor[collection.status] ?? "bg-muted text-muted-foreground"}`}>
            {collection.status}
          </span>
          <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${kindBadge.className}`}>{kindBadge.label}</span>
        </div>
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
          <span className="truncate">{getCollectionSecondaryMeta(collection)}</span>
          <span className="shrink-0">{collection.price}</span>
        </div>
        <div className="w-full h-1 rounded-full bg-secondary mb-1.5">
          <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
        </div>
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-muted-foreground">{getCollectionMeta(collection)}</span>
          <span className="text-foreground">{collection.minted.toLocaleString()}/{collection.total.toLocaleString()}</span>
        </div>
      </div>
    </PrefetchLink>
  );
}

export function HomePage() {
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [kindFilter, setKindFilter] = useState("All");
  const [stats, setStats] = useState<HomeStat[]>([]);
  const [liveCollections, setLiveCollections] = useState<CollectionCard[]>([]);
  const [endingSoonCollections, setEndingSoonCollections] = useState<CollectionCard[]>([]);
  const [upcomingCollections, setUpcomingCollections] = useState<CollectionCard[]>([]);
  const [closedCollections, setClosedCollections] = useState<CollectionCard[]>([]);
  const [soldOutCollections, setSoldOutCollections] = useState<CollectionCard[]>([]);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [compatibilityItems, setCompatibilityItems] = useState<CompatibilityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const filteredLiveCollections = liveCollections.filter((collection) => matchesKind(collection, kindFilter));
  const filteredEndingSoonCollections = endingSoonCollections.filter((collection) => matchesKind(collection, kindFilter));
  const filteredUpcomingCollections = upcomingCollections.filter((collection) => matchesKind(collection, kindFilter));
  const filteredClosedCollections = closedCollections.filter((collection) => matchesKind(collection, kindFilter));
  const filteredSoldOutCollections = soldOutCollections.filter((collection) => matchesKind(collection, kindFilter));

  useEffect(() => {
    scheduleRoutePrefetch("explore");
    scheduleRoutePrefetch("tools");
  }, []);

  useEffect(() => {
    let cancelled = false;

    setLoading(true);
    api.getHome()
      .then((payload) => {
        if (!cancelled) {
          const nextStats = payload.stats;
          const nextLiveCollections = payload.liveCollections;
          const nextEndingSoonCollections = payload.endingSoonCollections;
          const nextUpcomingCollections = payload.upcomingCollections;
          const nextClosedCollections = payload.closedCollections;
          const nextSoldOutCollections = payload.soldOutCollections;
          const nextFaqs = payload.faqs;
          const nextCompatibilityItems = payload.compatibility;

          setStats(nextStats);
          setLiveCollections(nextLiveCollections);
          setEndingSoonCollections(nextEndingSoonCollections);
          setUpcomingCollections(nextUpcomingCollections);
          setClosedCollections(nextClosedCollections);
          setSoldOutCollections(nextSoldOutCollections);
          setFaqs(nextFaqs);
          setCompatibilityItems(nextCompatibilityItems);
          setError(null);
          scheduleRoutePrefetch("collection");
          const likelyNextCollection = nextLiveCollections[0] ?? nextUpcomingCollections[0] ?? nextClosedCollections[0] ?? nextSoldOutCollections[0] ?? null;

          if (likelyNextCollection) {
            void api.prefetchCollection(likelyNextCollection.id).catch((prefetchError) => {
              swallowPrefetchError(prefetchError);
            });
          }
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          setError(requestError instanceof Error ? requestError.message : "Failed to load home data");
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

  const spotlightCollection = filteredLiveCollections[0] ?? filteredUpcomingCollections[0] ?? filteredClosedCollections[0] ?? filteredSoldOutCollections[0] ?? null;
  const spotlightProgress = spotlightCollection ? getProgress(spotlightCollection) : 0;

  return (
    <div className="px-4">
      <section className="pt-6 pb-4">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-[10px] mb-4">
          <Zap className="w-2.5 h-2.5" /> OnMint marketplace shell
        </div>
        <h1 className="text-[28px] text-foreground mb-3" style={{ lineHeight: 1.05 }}>
          Memepad, sticker store and NFT store on <span className="text-primary">TON</span>
        </h1>
        <p className="text-sm text-muted-foreground mb-5 leading-relaxed">
          Discover live drops, sticker packs and proof-style collectibles without pretending the execution layer is already production on-chain.
        </p>
        <div className="mb-2 flex flex-col gap-2 min-[380px]:flex-row">
          <PrefetchLink to="/explore" route="explore" prefetchMode="intent" className="flex-1 rounded-2xl bg-primary py-3 text-center text-sm text-primary-foreground active:bg-primary/80 flex items-center justify-center gap-1.5">
            Explore Store <ArrowRight className="w-3.5 h-3.5" />
          </PrefetchLink>
          <PrefetchLink to="/create" prefetchMode="intent" className="flex-1 rounded-2xl border border-border bg-secondary py-3 text-center text-sm text-secondary-foreground active:bg-secondary/70">
            Creator Hub
          </PrefetchLink>
        </div>
        <PrefetchLink to="/tools" route="tools" prefetchMode="intent" className="inline-flex items-center gap-1.5 text-xs text-primary active:text-primary/70">
          View Tools <ArrowRight className="w-3 h-3" />
        </PrefetchLink>

        <div className="grid grid-cols-2 gap-2 mt-4">
          {stats.map(stat => (
            <div key={stat.label} className="bg-card border border-border rounded-2xl p-3">
              <div className="text-base text-foreground">{stat.value}</div>
              <div className="text-[10px] text-muted-foreground mt-0.5">{stat.label}</div>
            </div>
          ))}
        </div>
        {loading && <p className="text-[10px] text-muted-foreground mt-3">Loading live platform stats...</p>}
        {error && <p className="text-[10px] text-destructive mt-3">{error}</p>}
        <div className="flex gap-2 mt-4 overflow-x-auto pb-1 scrollbar-hide">
          {kindFilters.map((item) => (
            <button
              key={item}
              onClick={() => setKindFilter(item)}
              className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap ${kindFilter === item ? "bg-primary/20 text-primary" : "bg-secondary text-muted-foreground"}`}
            >
              {item}
            </button>
          ))}
        </div>

        {spotlightCollection && (
          <div className="mt-4 bg-card border border-border rounded-3xl p-3.5">
            <div className="flex items-center gap-2 text-[10px] text-primary mb-3">
              <Flame className="w-3.5 h-3.5" /> Spotlight mint
            </div>
            <div className="mb-3 flex gap-3">
              <ImageWithFallback src={spotlightCollection.img} alt={spotlightCollection.name} className="h-16 w-16 rounded-2xl object-cover shrink-0 min-[380px]:h-20 min-[380px]:w-20" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${statusColor[spotlightCollection.status] ?? "bg-muted text-muted-foreground"}`}>
                    {spotlightCollection.status}
                  </span>
                  <span className="text-[10px] text-muted-foreground">{getCollectionMeta(spotlightCollection)}</span>
                </div>
                <div className="text-sm text-foreground truncate">{spotlightCollection.name}</div>
                <div className="mb-2 truncate text-[11px] text-muted-foreground">by {spotlightCollection.creator}</div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="min-w-0 truncate text-muted-foreground">{getCollectionSecondaryMeta(spotlightCollection)}</span>
                  <span className="shrink-0 text-primary">{spotlightCollection.price}</span>
                </div>
              </div>
            </div>

            <div className="w-full h-1.5 rounded-full bg-secondary mb-3">
              <div className="h-full rounded-full bg-primary" style={{ width: `${spotlightProgress}%` }} />
            </div>

            <div className="mb-3 grid grid-cols-2 gap-2 min-[380px]:grid-cols-3">
              <div className="bg-secondary rounded-2xl p-2.5">
                <div className="text-xs text-foreground">{spotlightCollection.minted.toLocaleString()}</div>
                <div className="text-[9px] text-muted-foreground">Minted</div>
              </div>
              <div className="bg-secondary rounded-2xl p-2.5">
                <div className="text-xs text-foreground">{Math.round(spotlightProgress)}%</div>
                <div className="text-[9px] text-muted-foreground">Progress</div>
              </div>
              <div className="bg-secondary rounded-2xl p-2.5">
                <div className="text-xs text-foreground">{spotlightCollection.kind === "sticker_pack" ? spotlightCollection.stickerCount.toLocaleString() : spotlightCollection.total.toLocaleString()}</div>
                <div className="text-[9px] text-muted-foreground">{spotlightCollection.kind === "sticker_pack" ? "Stickers" : "Supply"}</div>
              </div>
            </div>

            <PrefetchLink
              to={`/collection/${spotlightCollection.id}`}
              route="collection"
              prefetchData={() => api.prefetchCollection(spotlightCollection.id)}
              className="w-full py-3 rounded-2xl bg-primary text-primary-foreground text-sm text-center flex items-center justify-center gap-1.5"
            >
              {getCollectionCta(spotlightCollection.status)} <ArrowRight className="w-3.5 h-3.5" />
            </PrefetchLink>
          </div>
        )}
      </section>

      {filteredLiveCollections.length > 0 && (
        <section className="py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base text-foreground">Live Now</h2>
            <PrefetchLink to="/explore" route="explore" prefetchMode="intent" className="text-xs text-primary active:text-primary/70">See All</PrefetchLink>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 snap-x snap-mandatory scrollbar-hide">
            {filteredLiveCollections.map(collection => (
              <CollectionRailCard key={collection.id} collection={collection} />
            ))}
          </div>
        </section>
      )}

      {filteredEndingSoonCollections.length > 0 && (
        <section className="py-4">
          <div className="flex items-center gap-1.5 mb-3 text-primary">
            <Flame className="w-4 h-4" />
            <h2 className="text-base text-foreground">Ending Soon</h2>
          </div>
          <div className="space-y-2">
            {filteredEndingSoonCollections.map(collection => (
              <CollectionListItem key={collection.id} collection={collection} />
            ))}
          </div>
        </section>
      )}

      {filteredUpcomingCollections.length > 0 && (
        <section className="py-4">
          <div className="flex items-center gap-1.5 mb-3 text-primary">
            <Rocket className="w-4 h-4" />
            <h2 className="text-base text-foreground">Upcoming Drops</h2>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4 snap-x snap-mandatory scrollbar-hide">
            {filteredUpcomingCollections.map(collection => (
              <CollectionRailCard key={collection.id} collection={collection} />
            ))}
          </div>
        </section>
      )}

      {filteredSoldOutCollections.length > 0 && (
        <section className="py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base text-foreground">Sold Out Highlights</h2>
            <PrefetchLink to="/explore" route="explore" prefetchMode="intent" className="text-xs text-primary active:text-primary/70">Browse Archive</PrefetchLink>
          </div>
          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
            {filteredSoldOutCollections.map(collection => (
              <PrefetchLink
                key={collection.id}
                to={`/collection/${collection.id}`}
                route="collection"
                prefetchData={() => api.prefetchCollection(collection.id)}
                className="bg-card border border-border rounded-2xl overflow-hidden active:border-primary/20"
              >
                <div className="relative h-24 overflow-hidden">
                  <ImageWithFallback src={collection.img} alt={collection.name} className="w-full h-full object-cover" />
                  <span className="absolute top-2 left-2 text-[9px] px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-400">Sold Out</span>
                </div>
                <div className="p-3">
                  <div className="text-xs text-foreground truncate mb-0.5">{collection.name}</div>
                  <div className="text-[10px] text-muted-foreground mb-2">{collection.minted.toLocaleString()} / {collection.total.toLocaleString()} minted</div>
                  <div className="text-[10px] text-primary">View Collection</div>
                </div>
              </PrefetchLink>
            ))}
          </div>
        </section>
      )}

      {filteredClosedCollections.length > 0 && (
        <section className="py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base text-foreground">Mint Closed</h2>
            <PrefetchLink to="/explore" route="explore" prefetchMode="intent" className="text-xs text-primary active:text-primary/70">Browse Closed</PrefetchLink>
          </div>
          <div className="space-y-2">
            {filteredClosedCollections.map(collection => (
              <CollectionListItem key={collection.id} collection={collection} />
            ))}
          </div>
        </section>
      )}

      <section className="py-4">
        <div className="flex items-end justify-between gap-3 mb-3">
          <div>
            <h2 className="text-base text-foreground">Create on OnMint</h2>
            <p className="text-[11px] text-muted-foreground mt-1">NFTs keep the mature flow, stickers add pack claims, and SBT stays clearly experimental.</p>
          </div>
          <PrefetchLink to="/create" prefetchMode="intent" className="text-xs text-primary active:text-primary/70 shrink-0">Create</PrefetchLink>
        </div>
        <div className="space-y-3">
          <PrefetchLink to="/create/nft" prefetchMode="intent" className="flex items-center gap-3 p-4 bg-card border border-border rounded-2xl active:border-primary/30">
            <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm text-foreground">Create NFT</div>
              <div className="text-[11px] text-muted-foreground">Use the existing generate and upload NFT flows.</div>
            </div>
            <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </PrefetchLink>
          <PrefetchLink to="/create/stickers" prefetchMode="intent" className="flex items-center gap-3 p-4 bg-card border border-border rounded-2xl active:border-cyan-500/30">
            <div className="w-11 h-11 rounded-xl bg-cyan-500/10 flex items-center justify-center shrink-0">
              <Sticker className="w-5 h-5 text-cyan-400" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm text-foreground">Create Stickers</div>
              <div className="text-[11px] text-muted-foreground">Generate WEBM or upload TGS packs and enable Telegram claims.</div>
            </div>
            <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </PrefetchLink>
          <PrefetchLink to="/create/sbt" prefetchMode="intent" className="flex items-center gap-3 p-4 bg-card border border-border rounded-2xl active:border-amber-500/30">
            <div className="w-11 h-11 rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
              <BadgeAlert className="w-5 h-5 text-amber-300" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm text-foreground">Create SBT</div>
              <div className="text-[11px] text-muted-foreground">Build an experimental proof-style collectible shell.</div>
            </div>
            <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </PrefetchLink>
        </div>
      </section>

      <section className="py-4">
        <h2 className="text-base text-foreground mb-3">Why People Mint Here</h2>
        <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
          {features.map(feature => (
            <div key={feature.title} className="bg-card border border-border rounded-2xl p-3">
              <feature.icon className="w-5 h-5 text-primary mb-2" />
              <div className="text-xs text-foreground">{feature.title}</div>
              <div className="text-[10px] text-muted-foreground mt-1">{feature.desc}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="py-4">
        <div className="bg-card border border-border rounded-2xl p-5 text-center">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-[10px] mb-3">
            <Zap className="w-2.5 h-2.5" /> TON Native
          </div>
          <h2 className="text-base text-foreground mb-2">TON Ecosystem</h2>
          <p className="text-xs text-muted-foreground mb-4">Wallets, marketplaces and standards already aligned with the mint flow.</p>
          <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-3">
            {compatibilityItems.map(item => (
              <div key={item.label} className="bg-secondary rounded-xl p-2.5">
                <div className="text-xs text-foreground">{item.label}</div>
                <div className="text-[9px] text-muted-foreground mt-0.5">{item.sub}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-4 pb-6">
        <h2 className="text-base text-foreground mb-3">FAQ</h2>
        <div className="space-y-2">
          {faqs.map((faq, index) => (
            <div key={index} className="bg-card border border-border rounded-2xl overflow-hidden">
              <button onClick={() => setOpenFaq(openFaq === index ? null : index)} className="w-full flex items-center justify-between p-3.5 text-left">
                <span className="text-foreground text-xs pr-2">{faq.q}</span>
                {openFaq === index ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
              </button>
              {openFaq === index && (
                <div className="px-3.5 pb-3.5">
                  <p className="text-[11px] text-muted-foreground leading-relaxed">{faq.a}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
