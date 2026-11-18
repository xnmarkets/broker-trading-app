import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { MarketTabs } from "@/components/market-tabs";
import { CountUp, SwipeRow } from "@/components/motion";
import { Phone } from "@/components/phone";
import { Button, DownloadIcon, Section, SectionHead } from "@/components/ui";
import { accountTypes, faqs, features, instruments, pro, screens, site, stats, steps } from "@/lib/site";

const gallery = [
  { ...screens.home, caption: "Home" },
  { ...screens.markets, caption: "Markets" },
  { ...screens.wallet, caption: "Wallet" },
  { ...screens.accounts, caption: "Account types" },
];

const promises = [
  { icon: "gauge" as const, text: "Free to download" },
  { icon: "layers" as const, text: "No real money at risk" },
  { icon: "chat" as const, text: "Sign in with your phone" },
];

export default function HomePage() {
  return (
    <>
      {/* ───────────── Hero ───────────── */}
      <div className="relative -mt-16 overflow-hidden pt-16">
        <div className="grid-bg pointer-events-none absolute inset-0" />
        <div className="iris-glow drift pointer-events-none absolute top-40 left-1/2 h-[420px] w-[420px] -translate-x-1/2 sm:top-24 sm:left-auto sm:right-[-8%] sm:h-[560px] sm:w-[640px] sm:translate-x-0" />

        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-10 px-5 pt-8 pb-14 sm:pt-14 lg:grid-cols-[1.05fr_1fr] lg:gap-14 lg:pt-20 lg:pb-28">
          <div className="text-center lg:text-left">
            <h1
              data-reveal
              style={{ "--d": 1 } as React.CSSProperties}
              className="text-[2.75rem] leading-[1.02] font-semibold tracking-tight text-balance sm:text-6xl lg:text-[4.2rem]"
            >
              Learn to trade on{" "}
              <span className="bg-gradient-to-r from-accent via-[#8a6cf0] to-accent bg-clip-text text-transparent">
                real market prices.
              </span>
            </h1>
            <p
              data-reveal
              style={{ "--d": 2 } as React.CSSProperties}
              className="mx-auto mt-5 max-w-md text-[17px] leading-relaxed text-fg-dim lg:mx-0 lg:max-w-lg lg:text-lg"
            >
              Forex, gold, oil and crypto with a virtual {site.startingBalance}. Real charts and real order types, with none of your own
              money at risk.
            </p>
            <div
              data-reveal
              style={{ "--d": 3 } as React.CSSProperties}
              className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center lg:justify-start"
            >
              <Button href="/download" className="h-14 text-base sm:h-auto sm:text-sm">
                <DownloadIcon className="h-5 w-5" />
                Download for Android
              </Button>
              <Button href="/platform" variant="secondary" className="h-14 text-base sm:h-auto sm:text-sm">
                Take the tour
              </Button>
            </div>
            <ul
              data-reveal
              style={{ "--d": 4 } as React.CSSProperties}
              className="mt-8 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-fg-dim lg:justify-start"
            >
              {promises.map((p) => (
                <li key={p.text} className="flex items-center gap-1.5">
                  <Icon name={p.icon} className="h-4 w-4 text-accent" />
                  {p.text}
                </li>
              ))}
            </ul>
          </div>

          {/* Phone stage */}
          <div className="relative mx-auto h-[470px] w-full max-w-[400px] sm:h-[600px] sm:max-w-[440px]">
            <div className="float-slow absolute top-12 left-0 hidden w-[230px] sm:block" style={{ "--r": "-6deg" } as React.CSSProperties}>
              <Phone {...screens.markets} />
            </div>
            <div
              className="float absolute top-0 left-1/2 w-[220px] -translate-x-1/2 sm:right-0 sm:left-auto sm:w-[270px] sm:translate-x-0"
              style={{ "--r": "2deg" } as React.CSSProperties}
            >
              <Phone {...screens.home} priority />
            </div>
            {/* Glass chips naming real app features (no invented prices) */}
            <div className="float-slow absolute top-24 left-0 rounded-2xl border border-line bg-surface/85 px-3.5 py-2.5 shadow-[0_12px_30px_-12px_rgba(30,26,60,0.3)] backdrop-blur-md sm:top-auto sm:bottom-28 sm:left-2">
              <p className="text-[10px] tracking-wider text-fg-mute uppercase">Virtual balance</p>
              <p className="font-mono text-sm font-semibold">{site.startingBalance}</p>
            </div>
            <div className="float absolute right-0 bottom-20 rounded-2xl border border-line bg-surface/85 px-3.5 py-2.5 shadow-[0_12px_30px_-12px_rgba(30,26,60,0.3)] backdrop-blur-md sm:right-auto sm:bottom-10 sm:left-24">
              <p className="text-[10px] tracking-wider text-fg-mute uppercase">Leverage up to</p>
              <p className="font-mono text-sm font-semibold text-up">1:2000</p>
            </div>
          </div>
        </div>
      </div>

      {/* ───────────── Instrument marquee ───────────── */}
      <div className="overflow-hidden border-y border-line bg-surface/60 py-3.5" aria-label="Available markets">
        <div className="marquee flex w-max gap-8">
          {[...instruments, ...instruments].map((i, n) => (
            <span key={n} className="flex items-baseline gap-2 whitespace-nowrap" aria-hidden={n >= instruments.length}>
              <span className="font-mono text-sm font-medium">{i.symbol}</span>
              <span className="text-xs text-fg-mute">{i.name}</span>
            </span>
          ))}
        </div>
      </div>

      {/* ───────────── Stats ───────────── */}
      <div className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-3 px-5 py-10 lg:grid-cols-4 lg:gap-4 lg:py-16">
        {stats.map((s, i) => (
          <div key={s.label} data-reveal style={{ "--d": i } as React.CSSProperties} className="panel p-5 sm:p-6">
            <CountUp value={s.value} className="font-mono text-[1.65rem] font-semibold tracking-tight sm:text-4xl" />
            <p className="mt-1.5 text-xs leading-snug text-fg-dim sm:text-sm">{s.label}</p>
          </div>
        ))}
      </div>

      {/* ───────────── Markets (tabs) ───────────── */}
      <div className="border-t border-line">
        <Section className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
          <div className="lg:sticky lg:top-28">
            <SectionHead
              eyebrow="Markets"
              title={`${instruments.length} markets, one account.`}
              sub="Every market uses the same order ticket, so what you learn on EURUSD carries straight over to gold or Bitcoin."
            />
            <Link data-reveal href="/markets" className="mt-6 inline-flex min-h-11 items-center text-sm font-medium text-accent hover:text-fg">
              See every market →
            </Link>
          </div>
          <div data-reveal className="min-w-0">
            <MarketTabs />
          </div>
        </Section>
      </div>

      {/* ───────────── App gallery (swipe on phones) ───────────── */}
      <div className="overflow-hidden border-t border-line bg-surface/40">
        <Section>
          <SectionHead eyebrow="The app" title="See it before you install it." sub="Real screens from the app, not mock-ups. Swipe through." />
          <div className="mt-10">
            <SwipeRow cols="md:grid-cols-4" itemClass="w-[64%] sm:w-[40%]">
              {gallery.map((g, i) => (
                <figure key={g.caption} data-reveal style={{ "--d": i } as React.CSSProperties}>
                  <Phone src={g.src} alt={g.alt} />
                  <figcaption className="mt-4 text-center text-sm text-fg-dim">{g.caption}</figcaption>
                </figure>
              ))}
            </SwipeRow>
          </div>
        </Section>
      </div>

      {/* ───────────── Tools ───────────── */}
      <div className="border-t border-line">
        <Section>
          <SectionHead
            eyebrow="The platform"
            title="Everything a trading desk has, on your phone."
            sub="Live quotes, leverage, margin, stops and swaps work the way they do at a broker. Mistakes cost virtual dollars, not real ones."
          />

          <div className="mt-10 grid grid-cols-1 gap-4 lg:mt-14 lg:grid-cols-[1.1fr_1fr] [&>*]:min-w-0">
            <div data-reveal className="panel relative overflow-hidden p-5 sm:p-8">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="ping absolute inline-flex h-full w-full rounded-full bg-up" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-up" />
                </span>
                <p className="text-sm font-medium">Charts</p>
              </div>
              <p className="mt-1 max-w-sm text-sm text-fg-dim">Candlesticks from 1 minute to 1 day, with the live bid and ask on the chart.</p>
              <div className="mt-5 overflow-hidden rounded-xl border border-line">
                <Image src={screens.chart.src} alt={screens.chart.alt} width={760} height={1024} className="h-auto w-full" />
              </div>
            </div>

            <SwipeRow cols="md:grid-cols-2" itemClass="w-[78%] sm:w-[46%]">
              {features.map((f, i) => (
                <div key={f.title} data-reveal style={{ "--d": i % 2 } as React.CSSProperties} className="panel lift flex h-full flex-col justify-between gap-6 p-5 sm:p-6">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-accent-dim text-accent">
                    <Icon name={f.icon} />
                  </span>
                  <div>
                    <p className="font-medium">{f.title}</p>
                    <p className="mt-1.5 text-sm leading-relaxed text-fg-dim">{f.body}</p>
                  </div>
                </div>
              ))}
            </SwipeRow>
          </div>
        </Section>
      </div>

      {/* ───────────── Accounts (swipe on phones) ───────────── */}
      <div className="overflow-hidden border-t border-line bg-surface/40">
        <Section>
          <SectionHead
            eyebrow="Account types"
            title="Practise with the pricing you'll meet later."
            sub="Spread-only, or raw spread plus commission: the two models most brokers offer. See how each changes the cost of a trade."
          />
          <div className="mt-10">
            <SwipeRow itemClass="w-[80%] sm:w-[46%]">
              {accountTypes.map((a, i) => (
                <div
                  key={a.name}
                  data-reveal
                  style={{ "--d": i } as React.CSSProperties}
                  className={`panel lift flex h-full flex-col p-6 ${i === 1 ? "border-accent/50 bg-[#eeebfb]" : ""}`}
                >
                  <div className="flex items-center justify-between">
                    <p className="font-semibold">{a.name}</p>
                    {i === 0 ? <span className="rounded-md bg-up/15 px-2 py-0.5 text-[10px] font-semibold text-up">START HERE</span> : null}
                  </div>
                  <p className="mt-6 font-mono text-4xl font-semibold tracking-tight">{a.spread}</p>
                  <p className="mt-1 text-xs text-fg-mute">spread from, EURUSD</p>
                  <div className="mt-6 space-y-2 border-t border-line pt-5 text-sm">
                    <p className="flex justify-between gap-4">
                      <span className="text-fg-mute">Commission</span>
                      <span className="text-right">{a.commission}</span>
                    </p>
                    <p className="flex justify-between gap-4">
                      <span className="text-fg-mute">Suited to</span>
                      <span className="text-right">{a.forWho}</span>
                    </p>
                  </div>
                </div>
              ))}
            </SwipeRow>
          </div>
          <div className="mt-8 text-center md:text-left">
            <Link href="/accounts" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:text-fg">
              Compare account types →
            </Link>
          </div>
        </Section>
      </div>

      {/* ───────────── Pro ───────────── */}
      <div className="border-t border-line">
        <Section>
          <div data-reveal className="panel grid overflow-hidden lg:grid-cols-2">
            <div className="p-6 sm:p-12">
              <p className="eyebrow">XN Markets Pro</p>
              <h2 className="mt-3 text-[1.9rem] leading-[1.12] font-semibold tracking-tight text-balance sm:text-4xl">Find out where your edge is.</h2>
              <p className="mt-4 text-base leading-relaxed text-fg-dim">
                Pro turns your closed trades into a performance report, so you can see which markets and which direction actually work for you.
              </p>
              <div className="mt-7 grid grid-cols-2 gap-3">
                {pro.plans.map((p) => (
                  <div key={p.name} className={`rounded-xl border p-4 ${p.best ? "border-accent/50 bg-accent-dim" : "border-line-strong"}`}>
                    <p className="text-xs text-fg-dim">{p.name}</p>
                    <p className="mt-1 font-mono text-2xl font-semibold">{p.price}</p>
                    <p className="mt-1 text-[11px] leading-snug text-fg-mute">{p.note}</p>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs text-fg-mute">Optional. The app and your practice balance are free.</p>
              <Link href="/pro" className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-accent hover:text-fg">
                About Pro →
              </Link>
            </div>
            <div className="relative border-t border-line bg-ink lg:border-t-0 lg:border-l">
              <Image src={screens.pro.src} alt={screens.pro.alt} width={760} height={855} className="h-full w-full object-cover object-top" />
            </div>
          </div>
        </Section>
      </div>

      {/* ───────────── Steps (timeline on phones) ───────────── */}
      <div className="border-t border-line bg-surface/40">
        <Section>
          <SectionHead eyebrow="Getting started" title="From download to first trade in a minute." />
          <ol className="relative mt-10 grid gap-8 lg:mt-14 lg:grid-cols-4 lg:gap-6">
            <span className="absolute top-2 bottom-2 left-[19px] w-px bg-gradient-to-b from-accent/60 via-line-strong to-transparent lg:hidden" aria-hidden />
            {steps.map((s, i) => (
              <li key={s.title} data-reveal style={{ "--d": i } as React.CSSProperties} className="relative flex gap-5 lg:block">
                <span className="relative z-10 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-accent/40 bg-ink font-mono text-sm text-accent">
                  {i + 1}
                </span>
                <div className="lg:mt-5">
                  <p className="font-medium">{s.title}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-fg-dim">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      </div>

      {/* ───────────── FAQ teaser ───────────── */}
      <div className="border-t border-line">
        <Section className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_1.4fr] lg:gap-16 [&>*]:min-w-0">
          <div>
            <SectionHead eyebrow="FAQ" title="Good questions." />
            <Link data-reveal href="/help" className="mt-6 inline-flex min-h-11 items-center text-sm font-medium text-accent hover:text-fg">
              All questions →
            </Link>
          </div>
          <div data-reveal className="divide-y divide-line border-y border-line">
            {faqs.slice(0, 4).map((f) => (
              <details key={f.q} className="group">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-6 py-4 text-base font-medium [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line-strong text-fg-dim transition-transform duration-300 group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="pb-5 pr-10 text-sm leading-relaxed text-fg-dim">{f.a}</p>
              </details>
            ))}
          </div>
        </Section>
      </div>

      {/* ───────────── CTA ───────────── */}
      <Section className="pt-0">
        <div
          data-reveal
          className="relative overflow-hidden rounded-[1.75rem] border border-accent/30 bg-gradient-to-br from-[#e6e1fb] via-[#efebfb] to-surface px-6 pt-12 pb-0 text-center sm:px-12 sm:pt-16"
        >
          <div className="iris-glow drift pointer-events-none absolute -top-32 left-1/2 h-80 w-[36rem] -translate-x-1/2" />
          <h2 className="relative text-[2rem] leading-tight font-semibold tracking-tight text-balance sm:text-5xl">
            Start with a virtual {site.startingBalance}.
          </h2>
          <p className="relative mx-auto mt-4 max-w-md text-base text-fg-dim">
            Make every beginner mistake on practice money. Install the app and place your first trade today.
          </p>
          <div className="relative mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <Button href="/download" className="h-14 text-base sm:h-auto sm:text-sm">
              <DownloadIcon className="h-5 w-5" />
              Download for Android
            </Button>
          </div>
          {/* Phone peeking up from the bottom edge */}
          <div className="relative mx-auto mt-10 h-[220px] w-[220px] overflow-hidden sm:h-[260px] sm:w-[260px]">
            <Phone {...screens.markets} />
          </div>
        </div>
      </Section>
    </>
  );
}
