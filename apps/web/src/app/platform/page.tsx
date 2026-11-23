import type { Metadata } from "next";
import Image from "next/image";
import { PageHero } from "@/components/page-hero";
import { Phone } from "@/components/phone";
import { Button, DownloadIcon, Section, SectionHead } from "@/components/ui";
import { features, screens } from "@/lib/site";

export const metadata: Metadata = {
  title: "Platform",
  description: "A tour of the XN Markets app: home, markets, charts, wallet and account types, shown with real screenshots.",
};

const tour = [
  {
    screen: screens.home,
    title: "Home",
    body: "Equity, balance, free margin and margin level at the top, with quick actions and your watchlist underneath. One look tells you where your account stands.",
  },
  {
    screen: screens.markets,
    title: "Markets",
    body: "All 14 markets with live bid, ask and daily change. Filter by asset class, search by name, and long-press to add a favourite.",
  },
  {
    screen: screens.wallet,
    title: "Wallet",
    body: "Your practice balance, the account you're trading on, and its open positions and pending orders, all on one screen.",
  },
];

export default function PlatformPage() {
  return (
    <>
      <PageHero
        eyebrow="Platform"
        title="A real trading app, with practice money."
        sub="Everything below is a screenshot of the app as it ships. No mock-ups."
      >
        <div className="mt-8">
          <Button href="/download">
            <DownloadIcon />
            Download for Android
          </Button>
        </div>
      </PageHero>

      <Section className="space-y-24 sm:space-y-32">
        {tour.map((t, i) => (
          <div key={t.title} className="grid items-center gap-12 md:grid-cols-2">
            <div className={`mx-auto w-[250px] sm:w-[280px] ${i % 2 ? "md:order-2" : ""}`}>
              <Phone {...t.screen} />
            </div>
            <div className="max-w-md">
              <p className="font-mono text-xs text-accent">0{i + 1}</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight">{t.title}</h2>
              <p className="mt-4 text-base leading-relaxed text-fg-dim">{t.body}</p>
            </div>
          </div>
        ))}

        <div className="grid items-center gap-12 md:grid-cols-2">
          <div className="max-w-md md:order-2">
            <p className="font-mono text-xs text-accent">04</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight">Charts</h2>
            <p className="mt-4 text-base leading-relaxed text-fg-dim">
              Candlesticks on seven timeframes, from 1 minute to 1 day. The live bid and ask sit on the right edge, with buy and sell one tap below.
            </p>
          </div>
          <div className="panel overflow-hidden p-2">
            <Image src={screens.chart.src} alt={screens.chart.alt} width={760} height={1024} className="h-auto w-full rounded-xl" />
          </div>
        </div>
      </Section>

      <div className="border-t border-line bg-surface/40">
        <Section>
          <SectionHead eyebrow="Built in" title="What comes with every account." />
          <div className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title} className="border-t border-line pt-5">
                <p className="font-medium">{f.title}</p>
                <p className="mt-2 text-sm leading-relaxed text-fg-dim">{f.body}</p>
              </div>
            ))}
          </div>
        </Section>
      </div>
    </>
  );
}
