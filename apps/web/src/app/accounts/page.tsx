import type { Metadata } from "next";
import { Button, Card, Eyebrow, Heading, Section } from "@/components/ui";
import { accountTypes, steps } from "@/lib/site";

export const metadata: Metadata = {
  title: "Accounts",
  description:
    "XN Markets account types: Standard with spread-only pricing, and Raw with raw spreads plus a fixed commission per side.",
};

export default function AccountsPage() {
  return (
    <>
      <Section className="pb-8">
        <Eyebrow>Accounts</Eyebrow>
        <Heading sub="Two ways to pay for a trade. Pick the one that matches how often you trade — you choose your account type when you sign up in the app.">
          Choose How You Pay
        </Heading>
      </Section>

      <Section className="pt-0">
        <div className="grid gap-5 md:grid-cols-2">
          {accountTypes.map((a) => (
            <Card
              key={a.name}
              className={a.highlight ? "ring-1 ring-gold/40" : ""}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold">{a.name}</h3>
                {a.highlight ? (
                  <span className="rounded-full bg-gold/15 px-3 py-1 text-xs font-semibold text-gold">
                    For active traders
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-fg-dim">{a.tagline}</p>
              <ul className="mt-6 space-y-3">
                {a.points.map((p) => (
                  <li key={p} className="flex gap-3 text-sm text-fg-dim">
                    <span className="text-gold">&#10003;</span>
                    {p}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>

        <p className="mt-6 text-xs leading-relaxed text-fg-mute">
          Exact spreads, commission rates and swap charges per instrument are shown in the app
          before you place a trade, and can change with market conditions.
        </p>
      </Section>

      <div className="border-t border-line bg-ink-2">
        <Section>
          <Eyebrow>Opening an account</Eyebrow>
          <Heading sub="Everything happens in the app — this site is information only.">
            How To Get Started
          </Heading>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s) => (
              <div key={s.step}>
                <span className="font-mono text-sm text-gold">{s.step}</span>
                <h3 className="mt-3 text-base font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-fg-dim">{s.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-10">
            <Button href="/download">Download the App</Button>
          </div>
        </Section>
      </div>
    </>
  );
}
