import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Section } from "@/components/ui";
import { legalDocs } from "@/lib/legal";

export function generateStaticParams() {
  return Object.keys(legalDocs).map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const doc = legalDocs[slug];
  return doc ? { title: doc.title, description: doc.intro } : {};
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = legalDocs[slug];
  if (!doc) notFound();

  return (
    <Section className="max-w-3xl">
      <p className="text-xs tracking-[0.22em] text-fg-mute uppercase">Legal</p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">{doc.title}</h1>
      <p className="mt-2 text-xs text-fg-mute">Last updated {doc.updated}</p>
      <p className="mt-6 text-base leading-relaxed text-fg-dim">{doc.intro}</p>

      <div className="mt-12 space-y-10">
        {doc.sections.map((s) => (
          <section key={s.heading}>
            <h2 className="text-lg font-semibold">{s.heading}</h2>
            {s.body.map((p) => (
              <p key={p} className="mt-3 text-sm leading-relaxed text-fg-dim">
                {p}
              </p>
            ))}
          </section>
        ))}
      </div>
    </Section>
  );
}
