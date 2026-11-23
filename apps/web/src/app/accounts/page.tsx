import type { Metadata } from "next";
import { PageHero } from "@/components/page-hero";
import { Phone } from "@/components/phone";
import { Section } from "@/components/ui";
import { accountTypes, screens } from "@/lib/site";

export const metadata: Metadata = {
  title: "Account types",
  description: "Standard, Zero Spread and Raw Spread: the three pricing models you can practise with in XN Markets.",
};

const rows = [
  { label: "Spread from", key: "spread" },
  { label: "Commission", key: "commission" },
  { label: "Suited to", key: "forWho" },
] as const;

export default function AccountsPage() {
  return (
    <>
      <PageHero
        eyebrow="Account types"
        title="Three ways to price a trade."
        sub="Each account type prices trades differently, the way brokers do. All three use market execution with no requotes, and you can switch between them in the app."
      />

      <Section>
        <div className="grid gap-4 md:grid-cols-3">
          {accountTypes.map((a, i) => (
            <div key={a.name} className={`panel flex flex-col p-7 ${i === 1 ? "border-accent/50 bg-[#eeebfb]" : ""}`}>
              <p className="text-lg font-semibold">{a.name}</p>
              <p className="mt-6 font-mono text-4xl font-semibold tracking-tight">{a.spread}</p>
              <p className="mt-1 text-xs text-fg-mute">spread from, on EURUSD</p>
              <dl className="mt-8 space-y-4 border-t border-line pt-6">
                {rows.slice(1).map((r) => (
                  <div key={r.key}>
                    <dt className="text-xs tracking-wide text-fg-mute uppercase">{r.label}</dt>
                    <dd className="mt-1 text-sm">{a[r.key]}</dd>
                  </div>
                ))}
                {a.note ? (
                  <div>
                    <dt className="text-xs tracking-wide text-fg-mute uppercase">Note</dt>
                    <dd className="mt-1 text-sm">{a.note}</dd>
                  </div>
                ) : null}
              </dl>
            </div>
          ))}
        </div>

        <p className="mt-8 max-w-3xl text-sm leading-relaxed text-fg-dim">
          Spreads float with the market and widen around high-impact news and the daily rollover. Commission is charged per lot when
          a trade opens and again when it closes. The figures above are for EURUSD; gold, oil and other markets have their own rates,
          which the app shows on each symbol. All balances are virtual.
        </p>
      </Section>

      <div className="border-t border-line bg-surface/40">
        <Section className="grid items-center gap-12 md:grid-cols-2">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">Not sure which to pick?</h2>
            <p className="mt-4 max-w-md text-base leading-relaxed text-fg-dim">
              Start on Standard. There&apos;s no commission to work out, so the only cost of a trade is the spread you can see on the
              ticket. Once you trade often, switch to Raw Spread and compare what the same trades cost you.
            </p>
          </div>
          <div className="mx-auto w-[260px]">
            <Phone {...screens.accounts} />
          </div>
        </Section>
      </div>
    </>
  );
}
