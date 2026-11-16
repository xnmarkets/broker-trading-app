import type { Metadata } from "next";
import { PhoneMock } from "@/components/phone-mock";
import { Button, Card, Eyebrow, Heading, Section } from "@/components/ui";
import { features } from "@/lib/site";

export const metadata: Metadata = {
  title: "Platform",
  description:
    "Inside the XN Markets app: live pricing, candlestick charts, market and pending orders, stop loss and take profit, positions, history, wallet and KYC.",
};

const screens = [
  {
    name: "Markets",
    body: "Every instrument in one list, grouped by asset class, with a search and a watchlist feel. Tap any symbol to go straight to its chart.",
  },
  {
    name: "Symbol & chart",
    body: "Candlestick charts across multiple timeframes with the live bid and ask above them, plus the buy and sell tickets one tap away.",
  },
  {
    name: "Order ticket",
    body: "Pick a lot size, set a stop loss and take profit, and see the margin the trade needs before you confirm it.",
  },
  {
    name: "Positions",
    body: "Open positions and pending orders with live floating P&L, partial closes and inline edits to your stops.",
  },
  {
    name: "Wallet",
    body: "Balance, equity, margin and free margin at a glance, with a full ledger of deposits, withdrawals and trade settlements.",
  },
  {
    name: "History & performance",
    body: "Every closed trade with its entry, exit, swap and commission, plus a performance view of how your account has moved.",
  },
];

export default function PlatformPage() {
  return (
    <>
      <div className="relative overflow-hidden border-b border-line">
        <div className="absolute inset-0 glow" />
        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-16 lg:grid-cols-2">
          <div>
            <Eyebrow>Powerful trading platform</Eyebrow>
            <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
              Professional Tools For <span className="gold-text">Every Trader</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-fg-dim">
              The whole platform fits in your pocket: streaming prices, real charts, a complete
              order toolkit and your funding — no desktop terminal, no second login.
            </p>
            <div className="mt-8">
              <Button href="/download">Download for Android</Button>
            </div>
          </div>
          <PhoneMock className="lg:justify-self-end" />
        </div>
      </div>

      <Section>
        <Eyebrow>Screen by screen</Eyebrow>
        <Heading sub="What you actually use day to day.">Inside the App</Heading>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {screens.map((s) => (
            <Card key={s.name}>
              <h3 className="text-base font-semibold">{s.name}</h3>
              <p className="mt-2 text-sm leading-relaxed text-fg-dim">{s.body}</p>
            </Card>
          ))}
        </div>
      </Section>

      <div className="border-t border-line bg-ink-2">
        <Section>
          <Eyebrow>Built in</Eyebrow>
          <Heading>Features That Come As Standard</Heading>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {features.map((f) => (
              <div key={f.title}>
                <h3 className="text-base font-semibold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-fg-dim">{f.body}</p>
              </div>
            ))}
          </div>
        </Section>
      </div>
    </>
  );
}
