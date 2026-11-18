import type { Metadata } from "next";
import { PageHero } from "@/components/page-hero";
import { Section } from "@/components/ui";
import { faqs, site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Help",
  description: `Answers about ${site.name}: Live and Demo accounts, prices, Pro, installing the APK, and how to reach support.`,
};

export default function HelpPage() {
  return (
    <>
      <PageHero eyebrow="Help" title="Questions, answered." sub="The things people ask us most. Still stuck? Open a ticket from Help & feedback in the app." />

      <Section className="grid gap-14 lg:grid-cols-[1fr_320px]">
        <div className="divide-y divide-line border-y border-line">
          {faqs.map((f) => (
            <details key={f.q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-base font-medium [&::-webkit-details-marker]:hidden">
                {f.q}
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line-strong text-fg-dim transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 max-w-2xl pr-10 text-sm leading-relaxed text-fg-dim">{f.a}</p>
            </details>
          ))}
        </div>

        <aside id="contact" className="panel h-fit scroll-mt-24 p-7">
          <p className="font-medium">Contact us</p>
          <p className="mt-3 text-sm leading-relaxed text-fg-dim">
            The fastest way is a ticket from <span className="text-fg">Help &amp; feedback</span> in the app: it includes your account
            details and lets you attach screenshots. Or email us:
          </p>
          <a href={`mailto:${site.email}`} className="mt-4 inline-block text-sm font-medium text-accent hover:text-fg">
            {site.email}
          </a>
        </aside>
      </Section>
    </>
  );
}
