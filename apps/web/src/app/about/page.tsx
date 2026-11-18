import type { Metadata } from "next";
import { PageHero } from "@/components/page-hero";
import { Button, Section } from "@/components/ui";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "About",
  description: `Why we built ${site.name}: a fast, honest trading app built for the phone.`,
};

const values = [
  { title: "Live and Demo", body: "Quotes follow the live market. Trade on your Live account, or switch to Demo to try an idea first." },
  { title: "The real mechanics", body: "Leverage, margin, spreads, commission and swap all work the way they do at a broker. Nothing is simplified away." },
  { title: "Made for the phone", body: "We didn't shrink a desktop terminal. Every screen was designed to be read in a glance between other things." },
  ];

export default function AboutPage() {
  return (
    <>
      <PageHero
        eyebrow="About"
        title="Trading, built for the phone."
        sub="We built XN Markets so you can trade the markets from anywhere, and practise on Demo whenever you want."
      />
      <Section>
        <div className="grid gap-x-12 gap-y-12 sm:grid-cols-2">
          {values.map((v) => (
            <div key={v.title} className="border-t border-line pt-6">
              <h2 className="text-lg font-semibold">{v.title}</h2>
              <p className="mt-3 text-base leading-relaxed text-fg-dim">{v.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-16 flex flex-wrap gap-3">
          <Button href="/download">Download the app</Button>
          <Button href={`mailto:${site.email}`} variant="secondary">
            Email us
          </Button>
        </div>
      </Section>
    </>
  );
}
