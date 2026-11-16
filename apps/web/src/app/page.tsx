import Link from "next/link";
import { PhoneMock } from "@/components/phone-mock";
import { Button, Card, Eyebrow, Heading, Section } from "@/components/ui";
import { categories, features, instruments, site, stats, steps } from "@/lib/site";

export default function HomePage() {
  return (
    <>
      {/* Hero */}
      <div className="relative overflow-hidden border-b border-line">
        <div className="absolute inset-0 glow" />
        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-16 lg:grid-cols-2 lg:py-24">
          <div>
            <Eyebrow>Trade &middot; Invest &middot; Grow</Eyebrow>
            <h1 className="text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">
              Trade Global Markets
              <br />
              <span className="gold-text">Anytime, Anywhere</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-fg-dim">
              {site.name} puts forex, gold, silver, oil and crypto in one app — live prices,
              floating spreads and a full order toolkit, all from your phone.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button href="/download">Download the App</Button>
              <Button href="/platform" variant="ghost">
                See the Platform
              </Button>
            </div>
            <div className="mt-10 flex flex-wrap gap-x-8 gap-y-3 text-sm text-fg-dim">
              <span>Segregated client funds</span>
              <span>Fast execution</span>
              <span>In-app support</span>
            </div>
          </div>

          <PhoneMock className="lg:justify-self-end" />
        </div>
      </div>

      {/* Instrument strip */}
      <div className="border-b border-line bg-ink-2">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap gap-x-8 gap-y-3 px-5 py-5">
          {instruments.slice(0, 8).map((i) => (
            <span key={i.symbol} className="font-mono text-xs tracking-wide text-fg-mute">
              {i.symbol}
              <span className="ml-2 text-gold/70">{i.category}</span>
            </span>
          ))}
          <Link href="/markets" className="font-mono text-xs text-gold hover:underline">
            ALL MARKETS &rarr;
          </Link>
        </div>
      </div>

      {/* Markets */}
      <Section>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <Eyebrow>A world of opportunities</Eyebrow>
            <Heading sub="Build a portfolio across four asset classes from a single account, with the same order tools on every instrument.">
              Trade {instruments.length} Instruments
            </Heading>
          </div>
          <Link href="/markets" className="text-sm font-semibold text-gold hover:underline">
            Explore all markets &rarr;
          </Link>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {categories.map((c) => (
            <Card key={c.name}>
              <p className="font-mono text-xs tracking-wide text-gold">{c.count}</p>
              <h3 className="mt-3 text-lg font-semibold">{c.name}</h3>
              <p className="mt-2 text-sm leading-relaxed text-fg-dim">{c.blurb}</p>
            </Card>
          ))}
        </div>
      </Section>

      {/* Stats */}
      <div className="border-y border-line bg-ink-2">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-12 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label}>
              <p className="font-mono text-3xl font-bold text-gold">{s.value}</p>
              <p className="mt-1 text-sm text-fg-dim">{s.label}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Features */}
      <Section>
        <Eyebrow>Why choose {site.name}</Eyebrow>
        <Heading sub="Everything a trade needs — charting, execution, risk management, funding and support — lives in one app, with no desktop terminal to install.">
          More Than Just a Trading App
        </Heading>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f) => (
            <Card key={f.title}>
              <h3 className="text-base font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-fg-dim">{f.body}</p>
            </Card>
          ))}
        </div>
      </Section>

      {/* Steps */}
      <div className="border-y border-line bg-ink-2">
        <Section>
          <Eyebrow>Getting started</Eyebrow>
          <Heading sub="Four steps from download to your first position.">How It Works</Heading>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s) => (
              <div key={s.step}>
                <span className="font-mono text-sm text-gold">{s.step}</span>
                <h3 className="mt-3 text-base font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-fg-dim">{s.body}</p>
              </div>
            ))}
          </div>
        </Section>
      </div>

      {/* CTA */}
      <Section className="text-center">
        <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
          One app. <span className="gold-text">Endless opportunities.</span>
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-base text-fg-dim">
          Install {site.name} on Android today and trade the markets from wherever you are.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button href="/download">Download for Android</Button>
          <Button href="/help" variant="ghost">
            Talk to Support
          </Button>
        </div>
      </Section>
    </>
  );
}
