import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { Phone } from "@/components/phone";
import { Button, DownloadIcon, PracticeBadge, Section, SectionHead } from "@/components/ui";
import { accountTypes, categories, features, instruments, pro, screens, site, stats, steps } from "@/lib/site";

export default function HomePage() {
  return (
    <>
      {/* ───────────── Hero ───────────── */}
      <div className="relative overflow-hidden">
        <div className="grid-bg pointer-events-none absolute inset-0" />
        <div className="iris-glow pointer-events-none absolute top-24 right-[-10%] h-[520px] w-[620px]" />

        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-14 px-5 pt-14 pb-20 lg:grid-cols-[1.05fr_1fr] lg:pt-20 lg:pb-28">
          <div>
            <PracticeBadge />
            <h1 className="mt-6 text-[2.6rem] leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl">
              Learn to trade on <span className="text-accent">real market prices.</span>
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-fg-dim">
              Forex, gold, oil and crypto with a virtual {site.startingBalance}. Real charts, real order
              types, real margin, and none of your own money at risk.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Button href="/download">
                <DownloadIcon />
                Download for Android
              </Button>
              <Button href="/platform" variant="secondary">
                Take the tour
              </Button>
            </div>
            <p className="mt-6 font-mono text-xs text-fg-mute">
              v{site.apkVersion} · Free · Sign in with your phone number
            </p>
          </div>

          <div className="relative mx-auto h-[500px] w-full max-w-[440px] sm:h-[600px]">
            <Phone
              {...screens.markets}
              className="absolute top-10 left-[5%] w-[50%] -rotate-[5deg] opacity-80 sm:left-0 sm:w-[240px]"
            />
            <Phone {...screens.home} priority className="absolute top-0 right-[3%] w-[58%] rotate-[3deg] sm:right-0 sm:w-[270px]" />
          </div>
        </div>
      </div>

      {/* ───────────── Instrument marquee ───────────── */}
      <div className="overflow-hidden border-y border-line bg-surface/60 py-4" aria-label="Available markets">
        <div className="marquee flex w-max gap-10">
          {[...instruments, ...instruments].map((i, n) => (
            <span key={n} className="flex items-baseline gap-2 whitespace-nowrap" aria-hidden={n >= instruments.length}>
              <span className="font-mono text-sm font-medium">{i.symbol}</span>
              <span className="text-xs text-fg-mute">{i.name}</span>
            </span>
          ))}
        </div>
      </div>

      {/* ───────────── Stats ───────────── */}
      <div className="mx-auto grid w-full max-w-6xl grid-cols-2 px-5 lg:grid-cols-4">
        {stats.map((s, i) => (
          <div
            key={s.label}
            className={`border-line py-10 ${i % 2 ? "pl-6" : "pr-6"} ${i < 2 ? "border-b lg:border-b-0" : ""} ${
              i % 2 ? "border-l" : ""
            } lg:border-l lg:px-8 lg:first:border-l-0 lg:first:pl-0`}
          >
            <p className="font-mono text-3xl font-semibold tracking-tight sm:text-4xl">{s.value}</p>
            <p className="mt-2 text-sm text-fg-dim">{s.label}</p>
          </div>
        ))}
      </div>

      {/* ───────────── Tools ───────────── */}
      <div className="border-t border-line">
        <Section>
          <SectionHead
            eyebrow="The platform"
            title="Everything a trading desk has, on your phone."
            sub="The same mechanics a broker's app runs on: live quotes, leverage, margin, stops and swaps. Mistakes cost virtual dollars, not real ones."
          />

          <div className="mt-14 grid gap-4 lg:grid-cols-[1.1fr_1fr]">
            <div className="panel relative overflow-hidden p-6 sm:p-8">
              <p className="text-sm font-medium">Charts</p>
              <p className="mt-1 max-w-sm text-sm text-fg-dim">
                Candlesticks from 1 minute to 1 day, with the live bid and ask drawn on the chart.
              </p>
              <div className="mt-6 overflow-hidden rounded-xl border border-line">
                <Image src={screens.chart.src} alt={screens.chart.alt} width={760} height={1024} className="h-auto w-full" />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {features.map((f) => (
                <div key={f.title} className="panel flex gap-4 p-5 sm:flex-col sm:justify-between sm:gap-6 sm:p-6">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-dim text-accent">
                    <Icon name={f.icon} />
                  </span>
                  <div>
                    <p className="text-sm font-medium">{f.title}</p>
                    <p className="mt-1.5 text-sm leading-relaxed text-fg-dim">{f.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Section>
      </div>

      {/* ───────────── Markets ───────────── */}
      <div className="border-t border-line bg-surface/40">
        <Section>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <SectionHead
              eyebrow="Markets"
              title={`${instruments.length} markets, one account.`}
              sub="Every market uses the same order ticket, so what you learn on EURUSD carries straight over to gold or Bitcoin."
            />
            <Link href="/markets" className="text-sm font-medium text-accent hover:text-fg">
              See every market →
            </Link>
          </div>

          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {categories.map((c) => (
              <div key={c.name} className="panel flex flex-col p-6">
                <p className="text-lg font-semibold">{c.name}</p>
                <p className="mt-1 font-mono text-xs text-accent">{c.detail}</p>
                <p className="mt-4 text-sm leading-relaxed text-fg-dim">{c.blurb}</p>
                <div className="mt-6 flex flex-wrap gap-1.5 pt-1">
                  {instruments
                    .filter((i) => i.category === c.name)
                    .map((i) => (
                      <span key={i.symbol} className="rounded-md bg-surface-3 px-2 py-1 font-mono text-[11px] text-fg-dim">
                        {i.symbol}
                      </span>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </Section>
      </div>

      {/* ───────────── Accounts ───────────── */}
      <div className="border-t border-line">
        <Section className="grid items-center gap-14 lg:grid-cols-[1fr_1.15fr]">
          <div className="order-2 mx-auto w-[260px] lg:order-1 lg:w-[290px]">
            <Phone {...screens.accounts} />
          </div>
          <div className="order-1 lg:order-2">
            <SectionHead
              eyebrow="Account types"
              title="Practise with the pricing you'll meet later."
              sub="Pick spread-only pricing or raw spread plus commission, the two models most brokers offer, and see how each one changes the cost of a trade."
            />
            <div className="mt-10 divide-y divide-line border-y border-line">
              {accountTypes.map((a) => (
                <div key={a.name} className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 py-5">
                  <p className="font-medium">{a.name}</p>
                  <p className="text-right font-mono text-sm">{a.spread}</p>
                  <p className="text-sm text-fg-dim">{a.forWho}</p>
                  <p className="text-right text-sm text-fg-dim">{a.commission}</p>
                </div>
              ))}
            </div>
            <Link href="/accounts" className="mt-6 inline-block text-sm font-medium text-accent hover:text-fg">
              Compare account types →
            </Link>
          </div>
        </Section>
      </div>

      {/* ───────────── Pro ───────────── */}
      <div className="border-t border-line bg-surface/40">
        <Section>
          <div className="panel grid overflow-hidden lg:grid-cols-2">
            <div className="p-8 sm:p-12">
              <p className="eyebrow">XN Markets Pro</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">Find out where your edge is.</h2>
              <p className="mt-4 text-base leading-relaxed text-fg-dim">
                Practice only helps if you learn from it. Pro turns your closed trades into a performance report, so you can see which
                markets and which direction actually work for you.
              </p>
              <div className="mt-8 grid gap-3 sm:grid-cols-2">
                {pro.plans.map((p) => (
                  <div key={p.name} className={`rounded-xl border p-4 ${p.best ? "border-accent/50 bg-accent-dim" : "border-line-strong"}`}>
                    <p className="text-xs text-fg-dim">Pro · {p.name}</p>
                    <p className="mt-1 font-mono text-2xl font-semibold">{p.price}</p>
                    <p className="mt-1 text-xs text-fg-mute">{p.note}</p>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs text-fg-mute">Optional. The app and your practice balance are free.</p>
              <Link href="/pro" className="mt-6 inline-block text-sm font-medium text-accent hover:text-fg">
                About Pro →
              </Link>
            </div>
            <div className="relative border-t border-line bg-ink lg:border-t-0 lg:border-l">
              <Image
                src={screens.pro.src}
                alt={screens.pro.alt}
                width={760}
                height={855}
                className="h-full w-full object-cover object-top"
              />
            </div>
          </div>
        </Section>
      </div>

      {/* ───────────── Steps ───────────── */}
      <div className="border-t border-line">
        <Section>
          <SectionHead eyebrow="Getting started" title="From download to first trade in a minute." />
          <ol className="mt-14 grid gap-px overflow-hidden rounded-[1.25rem] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.title} className="bg-ink p-6 sm:p-8">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-accent-dim font-mono text-sm text-accent">
                  {i + 1}
                </span>
                <p className="mt-6 font-medium">{s.title}</p>
                <p className="mt-2 text-sm leading-relaxed text-fg-dim">{s.body}</p>
              </li>
            ))}
          </ol>
        </Section>
      </div>

      {/* ───────────── CTA ───────────── */}
      <Section className="pt-0">
        <div className="relative overflow-hidden rounded-[1.75rem] border border-accent/30 bg-gradient-to-br from-[#1d1747] via-[#13112a] to-surface px-6 py-16 text-center sm:px-12">
          <div className="iris-glow pointer-events-none absolute -top-32 left-1/2 h-80 w-[36rem] -translate-x-1/2" />
          <h2 className="relative text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
            Start with a virtual {site.startingBalance}.
          </h2>
          <p className="relative mx-auto mt-4 max-w-md text-base text-fg-dim">
            Make every beginner mistake on practice money. Install the app and place your first trade today.
          </p>
          <div className="relative mt-9 flex flex-wrap justify-center gap-3">
            <Button href="/download">
              <DownloadIcon />
              Download for Android
            </Button>
            <Button href="/help" variant="secondary">
              Read the FAQ
            </Button>
          </div>
        </div>
      </Section>
    </>
  );
}
