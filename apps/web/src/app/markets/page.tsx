import type { Metadata } from "next";
import { Button, Card, Eyebrow, Heading, Section } from "@/components/ui";
import { categories, instruments } from "@/lib/site";

export const metadata: Metadata = {
  title: "Markets",
  description:
    "Every instrument available in the XN Markets app: forex majors and crosses, gold and silver, WTI crude oil, Bitcoin and Ethereum.",
};

export default function MarketsPage() {
  return (
    <>
      <Section className="pb-8">
        <Eyebrow>Markets</Eyebrow>
        <Heading sub="One account, four asset classes. Every instrument below trades with floating spreads, lot sizes from 0.01 and the same order tools.">
          What You Can Trade
        </Heading>
      </Section>

      <Section className="pt-0 pb-10">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {categories.map((c) => (
            <Card key={c.name}>
              <p className="font-mono text-xs tracking-wide text-gold">{c.count}</p>
              <h3 className="mt-3 text-lg font-semibold">{c.name}</h3>
              <p className="mt-2 text-sm leading-relaxed text-fg-dim">{c.blurb}</p>
            </Card>
          ))}
        </div>
      </Section>

      <Section className="pt-0">
        <div className="card overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs tracking-wide text-fg-mute uppercase">
              <tr>
                <th className="px-5 py-4 font-medium">Symbol</th>
                <th className="px-5 py-4 font-medium">Instrument</th>
                <th className="px-5 py-4 font-medium">Class</th>
                <th className="px-5 py-4 font-medium">Max leverage</th>
                <th className="hidden px-5 py-4 font-medium sm:table-cell">Min lot</th>
              </tr>
            </thead>
            <tbody>
              {instruments.map((i) => (
                <tr key={i.symbol} className="border-b border-line/60 last:border-0">
                  <td className="px-5 py-4 font-mono text-gold">{i.symbol}</td>
                  <td className="px-5 py-4 text-fg-dim">{i.name}</td>
                  <td className="px-5 py-4 text-fg-dim">{i.category}</td>
                  <td className="px-5 py-4 font-mono text-fg-dim">{i.leverage}</td>
                  <td className="hidden px-5 py-4 font-mono text-fg-dim sm:table-cell">{i.minLot}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mt-5 text-xs leading-relaxed text-fg-mute">
          Leverage shown is the maximum available and may be lower depending on your account type,
          your jurisdiction and current market conditions. Spreads are floating and widen around
          news events and at the daily rollover. Positions held overnight may be charged swap.
        </p>

        <div className="mt-10">
          <Button href="/download">Get the App</Button>
        </div>
      </Section>
    </>
  );
}
