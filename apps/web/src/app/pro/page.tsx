import type { Metadata } from "next";
import Image from "next/image";
import { PageHero } from "@/components/page-hero";
import { Button, Check, DownloadIcon, Section } from "@/components/ui";
import { pro, screens } from "@/lib/site";

export const metadata: Metadata = {
  title: "XN Markets Pro",
  description: "XN Markets Pro adds performance analytics, an equity curve and results by market. ₹199 for a month or ₹1,499 for a year.",
};

export default function ProPage() {
  return (
    <>
      <PageHero
        eyebrow="XN Markets Pro"
        title="Train like a pro."
        sub="See what works in your trading, with analytics built from every trade you close. Pro is optional: the app and your practice balance are free."
      />

      <Section className="grid items-start gap-12 lg:grid-cols-2">
        <div className="panel overflow-hidden">
          <Image src={screens.pro.src} alt={screens.pro.alt} width={760} height={855} className="h-auto w-full" />
        </div>

        <div>
          <ul className="space-y-6">
            {pro.features.map((f) => (
              <li key={f.title} className="flex gap-4">
                <Check />
                <div>
                  <p className="font-medium">{f.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-fg-dim">{f.body}</p>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-12 grid gap-4 sm:grid-cols-2">
            {pro.plans.map((p) => (
              <div key={p.name} className={`panel p-6 ${p.best ? "border-accent/50 bg-[#eeebfb]" : ""}`}>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Pro · {p.name}</p>
                  {p.best ? (
                    <span className="rounded-md bg-up/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-up">BEST VALUE</span>
                  ) : null}
                </div>
                <p className="mt-4 font-mono text-3xl font-semibold">{p.price}</p>
                <p className="mt-1 text-xs text-fg-mute">{p.note}</p>
              </div>
            ))}
          </div>

          <p className="mt-6 text-sm leading-relaxed text-fg-dim">
            Buy Pro inside the app with any UPI app, such as PhonePe, Google Pay or Paytm. Pro is a one-off pass with no auto-renewal. It unlocks
            features only and never adds funds.
          </p>
          <div className="mt-8">
            <Button href="/download">
              <DownloadIcon />
              Get the app
            </Button>
          </div>
        </div>
      </Section>
    </>
  );
}
