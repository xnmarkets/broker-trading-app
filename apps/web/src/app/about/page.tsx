import type { Metadata } from "next";
import { Button, Card, Eyebrow, Heading, Section } from "@/components/ui";
import { site, stats } from "@/lib/site";

export const metadata: Metadata = {
  title: "About Us",
  description: `About ${site.name} — who we are, what we build, and how we think about client money.`,
};

const values = [
  {
    title: "Transparent pricing",
    body: "You see the spread, the commission and the swap before you commit to a trade. No hidden markup, no surprise charge after the fact.",
  },
  {
    title: "Client funds first",
    body: "Client money is held separately from the funds we run the business on, and every movement is recorded in a ledger you can review.",
  },
  {
    title: "Mobile, properly",
    body: "We did not shrink a desktop terminal. The app was designed for a phone, for traders who check positions between other things.",
  },
  {
    title: "Support that answers",
    body: "Tickets go into a real queue with a real person on the other end, and the thread stays in your app so nothing gets lost.",
  },
];

export default function AboutPage() {
  return (
    <>
      <Section className="pb-8">
        <Eyebrow>About us</Eyebrow>
        <Heading sub={`${site.name} is a mobile-first trading platform. We built the app we wanted ourselves: live pricing, honest costs, and everything a trade needs on one screen.`}>
          Trade Today. A Brighter Tomorrow.
        </Heading>
      </Section>

      <Section className="pt-0">
        <div className="grid gap-5 sm:grid-cols-2">
          {values.map((v) => (
            <Card key={v.title}>
              <h3 className="text-base font-semibold">{v.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-fg-dim">{v.body}</p>
            </Card>
          ))}
        </div>
      </Section>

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

      <Section className="text-center">
        <h2 className="text-3xl font-bold tracking-tight">Questions before you start?</h2>
        <p className="mx-auto mt-4 max-w-xl text-base text-fg-dim">
          Our help centre covers the common ones, and you can always write to us directly.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button href="/help">Visit Help Centre</Button>
          <Button href={`mailto:${site.email}`} variant="ghost">
            Email Us
          </Button>
        </div>
      </Section>
    </>
  );
}
