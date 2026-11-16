import type { Metadata } from "next";
import { PageHero } from "@/components/page-hero";
import { Phone } from "@/components/phone";
import { Button, DownloadIcon, Section } from "@/components/ui";
import { categories, instruments, screens } from "@/lib/site";

export const metadata: Metadata = {
  title: "Markets",
  description: "The 14 markets you can practise on in XN Markets: forex majors and crosses, gold, silver, WTI crude, Bitcoin and Ethereum.",
};

export default function MarketsPage() {
  return (
    <>
      <PageHero
        eyebrow="Markets"
        title="Fourteen markets across four asset classes."
        sub="Every market streams live prices and uses the same order ticket, lot sizes from 0.01, and floating spreads that widen around news and the daily rollover."
      />

      <Section className="grid gap-14 lg:grid-cols-[1fr_300px]">
        <div className="space-y-12">
          {categories.map((c) => (
            <div key={c.name}>
              <div className="flex items-baseline justify-between gap-4 border-b border-line pb-3">
                <h2 className="text-xl font-semibold">{c.name}</h2>
                <p className="font-mono text-xs text-fg-mute">{c.detail}</p>
              </div>
              <ul>
                {instruments
                  .filter((i) => i.category === c.name)
                  .map((i) => (
                    <li key={i.symbol} className="grid grid-cols-[96px_1fr_auto] items-baseline gap-4 border-b border-line/60 py-3.5">
                      <span className="font-mono text-sm font-medium">{i.symbol}</span>
                      <span className="truncate text-sm text-fg-dim">{i.name}</span>
                      <span className="font-mono text-xs text-fg-mute">up to {i.leverage}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          <p className="text-xs leading-relaxed text-fg-mute">
            Leverage is the maximum for each market. You choose your own leverage in the app, and the cap per market still applies.
            Spreads and commission depend on your account type; overnight positions may be charged swap.
          </p>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <Phone {...screens.markets} className="mx-auto w-[260px] lg:w-full" />
          <p className="mt-4 text-center text-xs text-fg-mute">The Markets tab in the app</p>
          <div className="mt-6 flex justify-center">
            <Button href="/download">
              <DownloadIcon />
              Get the app
            </Button>
          </div>
        </aside>
      </Section>
    </>
  );
}
