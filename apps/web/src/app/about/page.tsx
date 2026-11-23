import type { Metadata } from "next";
import { PageHero } from "@/components/page-hero";
import { Button, Section } from "@/components/ui";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "About",
  description: `Why we built ${site.name}: a place to learn trading on real prices without risking real money.`,
};

const values = [
  { title: "Real prices, virtual money", body: "Quotes follow the live market, so practice feels like the real thing. The money is virtual, so a bad trade is a lesson, not a loss." },
  { title: "The real mechanics", body: "Leverage, margin, spreads, commission and swap all work the way they do at a broker. Nothing is simplified away." },
  { title: "Made for the phone", body: "We didn't shrink a desktop terminal. Every screen was designed to be read in a glance between other things." },
  { title: "Honest about what it is", body: "XN Markets is a simulator, and it says so on the welcome screen, in settings and on every page of this site." },
];

export default function AboutPage() {
  return (
    <>
      <PageHero
        eyebrow="About"
        title="Learn trading the hard way, without paying for it."
        sub="Most people learn to trade by losing real money. We built XN Markets so the expensive lessons cost virtual dollars instead."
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
