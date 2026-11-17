import type { ReactNode } from "react";

/** Compact header used at the top of every inner page. */
export function PageHero({ eyebrow, title, sub, children }: { eyebrow: string; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="relative overflow-hidden border-b border-line">
      <div className="grid-bg pointer-events-none absolute inset-0" />
      <div data-reveal className="relative mx-auto w-full max-w-6xl px-5 pt-10 pb-12 sm:pt-24 sm:pb-20">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-3 max-w-3xl text-[2.2rem] leading-[1.08] font-semibold tracking-tight text-balance sm:text-5xl">{title}</h1>
        {sub ? <p className="mt-5 max-w-2xl text-base leading-relaxed text-pretty text-fg-dim sm:text-lg">{sub}</p> : null}
        {children}
      </div>
    </div>
  );
}
