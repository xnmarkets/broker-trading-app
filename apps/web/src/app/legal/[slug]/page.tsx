import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { legalDocs } from "@/lib/legal";
import { legalPages } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(legalDocs).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const doc = legalDocs[(await params).slug];
  return doc ? { title: doc.title, description: doc.intro.slice(0, 160) } : {};
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = legalDocs[slug];
  if (!doc) notFound();

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-12 px-5 py-16 sm:py-24 lg:grid-cols-[220px_1fr]">
      <aside>
        <p className="eyebrow">Legal</p>
        <nav className="mt-4 flex flex-wrap gap-2 lg:flex-col lg:gap-1">
          {legalPages.map((p) => (
            <Link
              key={p.slug}
              href={`/legal/${p.slug}`}
              className={`rounded-lg px-3 py-2 text-sm transition-colors ${
                p.slug === slug ? "bg-accent-dim text-fg" : "text-fg-dim hover:bg-surface-2 hover:text-fg"
              }`}
            >
              {p.title}
            </Link>
          ))}
        </nav>
      </aside>

      <article className="max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{doc.title}</h1>
        <p className="mt-6 text-base leading-relaxed text-fg-dim">{doc.intro}</p>
        <div className="mt-10 space-y-8">
          {doc.sections.map((s) => (
            <section key={s.heading}>
              <h2 className="text-lg font-semibold">{s.heading}</h2>
              {s.body.map((p) => (
                <p key={p} className="mt-3 text-sm leading-relaxed text-fg-dim">{p}</p>
              ))}
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}
