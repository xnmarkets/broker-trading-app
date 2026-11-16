import Link from "next/link";
import { legalPages, nav, riskWarning, site } from "@/lib/site";
import { Logo } from "./logo";

const columns = [
  { title: "Quick Links", links: nav.map((n) => ({ href: n.href, label: n.label })) },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About Us" },
      { href: "/download", label: "Download" },
      ...legalPages.map((p) => ({ href: `/legal/${p.slug}`, label: p.title })),
    ],
  },
  {
    title: "Support",
    links: [
      { href: "/help", label: "Help Center" },
      { href: "/help#contact", label: "Contact Us" },
      { href: "/help#faq", label: "FAQ" },
      { href: "/download", label: "Download App" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-line bg-ink-2">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Logo className="h-10 w-auto" />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-fg-dim">
            Trade today. A brighter tomorrow.
          </p>
          <a
            href={`mailto:${site.email}`}
            className="mt-4 inline-block text-sm text-fg-dim hover:text-gold"
          >
            {site.email}
          </a>
        </div>

        {columns.map((col) => (
          <div key={col.title}>
            <h3 className="mb-4 text-sm font-semibold">{col.title}</h3>
            <ul className="space-y-2.5">
              {col.links.map((link) => (
                <li key={`${col.title}-${link.href}-${link.label}`}>
                  <Link href={link.href} className="text-sm text-fg-dim hover:text-gold">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="border-t border-line">
        <div className="mx-auto w-full max-w-6xl px-5 py-6">
          <p className="text-xs leading-relaxed text-fg-mute">{riskWarning}</p>
          <p className="mt-4 text-xs text-fg-mute">
            &copy; {new Date().getFullYear()} {site.name}. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
