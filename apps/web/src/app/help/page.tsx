import type { Metadata } from "next";
import { Card, Eyebrow, Heading, Section } from "@/components/ui";
import { faqs, legalPages, site } from "@/lib/site";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Help",
  description: `Answers to common questions about the ${site.name} app, accounts, verification, costs and support.`,
};

export default function HelpPage() {
  return (
    <>
      <Section className="pb-8">
        <Eyebrow>Help centre</Eyebrow>
        <Heading sub="The questions we get asked most. If yours is not here, open a ticket in the app or email us.">
          How Can We Help?
        </Heading>
      </Section>

      <Section id="faq" className="pt-0">
        <div className="divide-y divide-line card px-0 py-0">
          {faqs.map((f) => (
            <details key={f.q} className="group px-6 py-5">
              <summary className="cursor-pointer list-none text-base font-medium marker:hidden">
                <span className="flex items-start justify-between gap-6">
                  {f.q}
                  <span className="mt-0.5 text-gold transition-transform group-open:rotate-45">
                    +
                  </span>
                </span>
              </summary>
              <p className="mt-3 max-w-3xl text-sm leading-relaxed text-fg-dim">{f.a}</p>
            </details>
          ))}
        </div>
      </Section>

      <Section id="contact" className="pt-0">
        <div className="grid gap-5 sm:grid-cols-2">
          <Card>
            <h3 className="text-base font-semibold">Contact us</h3>
            <p className="mt-2 text-sm leading-relaxed text-fg-dim">
              The fastest route is a support ticket inside the app — it carries your account
              context and lets you attach screenshots. You can also write to us:
            </p>
            <a
              href={`mailto:${site.email}`}
              className="mt-4 inline-block text-sm font-semibold text-gold hover:underline"
            >
              {site.email}
            </a>
          </Card>
          <Card>
            <h3 className="text-base font-semibold">Legal &amp; policies</h3>
            <ul className="mt-4 space-y-2.5">
              {legalPages.map((p) => (
                <li key={p.slug}>
                  <Link href={`/legal/${p.slug}`} className="text-sm text-fg-dim hover:text-gold">
                    {p.title}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </Section>
    </>
  );
}
