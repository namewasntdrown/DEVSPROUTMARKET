import { useState } from "react";
import { BookOpen, ChevronDown, ChevronUp, Search, ExternalLink, Zap, HelpCircle, ChevronRight } from "lucide-react";

const faqs = [
  { q: "What wallets are supported?", a: "Tonkeeper, MyTonWallet, Tonhub, and OpenMask." },
  { q: "How much does deployment cost?", a: "Sticker and SBT flows can stay in simulation mode for now. Real gas applies only once a collection actually uses on-chain execution." },
  { q: "Can I create blind mint?", a: "Yes. Blind mint, reveal later, and gallery mint are supported." },
  { q: "How do sale phases work?", a: "Up to 10 phases with custom pricing, limits, and eligibility." },
  { q: "Sticker formats?", a: "WEBM and TGS are supported. Lottie JSON can be uploaded manually and compressed into TGS server-side." },
  { q: "Revenue split?", a: "Configure multiple wallets with custom percentage splits." },
  { q: "Telegram sticker claim?", a: "After mint, buyers can claim a Telegram sticker pack copy through OnMint Bot. This is not an official @sticker_bot integration." },
  { q: "Getgems sticker category?", a: "No guarantee. OnMint can expose sticker-pack metadata, but marketplace placement depends on external platforms." },
];

const docSections = [
  { title: "Getting Started", icon: Zap, items: ["OnMint Overview", "Wallet Setup", "Telegram Mini App"] },
  { title: "Creating", icon: BookOpen, items: ["NFT Flow", "Sticker Packs", "Experimental SBT"] },
  { title: "Sales", icon: HelpCircle, items: ["Phases", "Allowlists", "Simulation vs On-Chain"] },
  { title: "Management", icon: BookOpen, items: ["Dashboard", "Claims", "Payouts"] },
];

export function DocsPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <div className="px-4 pt-4">
      <h1 className="text-lg text-foreground mb-1">Docs & FAQ</h1>
      <p className="text-xs text-muted-foreground mb-5">Everything about OnMint</p>

      {/* Doc Sections */}
      <div className="space-y-2 mb-6">
        {docSections.map(section => (
          <div key={section.title} className="bg-card border border-border rounded-2xl p-4">
            <div className="flex items-center gap-2 mb-2.5">
              <section.icon className="w-4 h-4 text-primary" />
              <span className="text-sm text-foreground">{section.title}</span>
            </div>
            <div className="space-y-1">
              {section.items.map(item => (
                <button key={item} className="w-full flex items-center justify-between py-2 text-left">
                  <span className="text-xs text-muted-foreground">{item}</span>
                  <ChevronRight className="w-3 h-3 text-muted-foreground/50" />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* FAQ */}
      <h2 className="text-base text-foreground mb-3">FAQ</h2>
      <div className="space-y-2 mb-6">
        {faqs.map((f, i) => (
          <div key={i} className="bg-card border border-border rounded-2xl overflow-hidden">
            <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full flex items-center justify-between p-3.5 text-left">
              <span className="text-xs text-foreground pr-2">{f.q}</span>
              {openFaq === i ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
            </button>
            {openFaq === i && <div className="px-3.5 pb-3.5"><p className="text-[11px] text-muted-foreground leading-relaxed">{f.a}</p></div>}
          </div>
        ))}
      </div>

      {/* Support */}
      <div className="bg-card border border-border rounded-2xl p-5 text-center">
        <Zap className="w-6 h-6 text-primary mx-auto mb-2" />
        <div className="text-sm text-foreground mb-1">Need help?</div>
        <p className="text-[11px] text-muted-foreground mb-3">Open the bot or creator hub for the latest OnMint flows.</p>
        <button className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs active:bg-primary/80 inline-flex items-center gap-1.5">
          Contact <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
