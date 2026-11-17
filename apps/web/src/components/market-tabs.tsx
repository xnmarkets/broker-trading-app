"use client";

import { useState } from "react";
import { instruments, type Category } from "@/lib/site";

const tabs: ("All" | Category)[] = ["All", "Forex", "Metals", "Energies", "Crypto"];

/** Badge colour per asset class, echoing the app's coloured symbol icons. */
const tone: Record<Category, string> = {
  Forex: "bg-[#e2e7fb] text-[#2f43a8]",
  Metals: "bg-[#f8ecc4] text-[#7f5a00]",
  Energies: "bg-[#f6e1d2] text-[#97461a]",
  Crypto: "bg-[#fbe3cb] text-[#a14b06]",
};

/** Tabbed market list, styled after the app's Markets tab filter chips. */
export function MarketTabs() {
  const [tab, setTab] = useState<(typeof tabs)[number]>("All");
  const rows = tab === "All" ? instruments : instruments.filter((i) => i.category === tab);

  return (
    <div className="panel overflow-hidden">
      <div role="tablist" aria-label="Asset class" className="no-scrollbar flex gap-2 overflow-x-auto border-b border-line p-3">
        {tabs.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`h-10 shrink-0 rounded-full px-4 text-sm font-medium transition-colors active:scale-95 ${
              tab === t ? "bg-accent-dim text-fg ring-1 ring-accent/40" : "bg-surface-2 text-fg-dim hover:text-fg"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[1fr_auto] px-4 pt-3 pb-1 text-[11px] tracking-wider text-fg-mute uppercase sm:px-5">
        <span>Symbol</span>
        <span>Max leverage</span>
      </div>
      <ul key={tab} className="max-h-[440px] overflow-y-auto px-2 pb-2 sm:px-3">
        {rows.map((i, n) => (
          <li
            key={i.symbol}
            style={{ animationDelay: `${n * 35}ms` }}
            className="row-in grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-xl px-2 py-3 sm:px-2"
          >
            <span className={`grid h-10 w-10 place-items-center rounded-full font-mono text-[11px] font-semibold ${tone[i.category]}`}>
              {i.symbol.slice(0, 2)}
            </span>
            <span className="min-w-0">
              <span className="block font-mono text-sm font-semibold">{i.symbol}</span>
              <span className="block truncate text-xs text-fg-mute">{i.name}</span>
            </span>
            <span className="rounded-lg bg-surface-2 px-2.5 py-1 font-mono text-xs text-fg-dim">{i.leverage}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
