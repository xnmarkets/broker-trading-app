import Link from "next/link";
import { legalPages, nav, SIMULATOR_NOTICE, site } from "@/lib/site";
import { Logo } from "./logo";

const columns = [
  { title: "Product", links: [...nav.map((n) => ({ href: n.href, label: n.label })), { href: "/download", label: "Download" }] },
  { title: "Company", links: [{ href: "/about", label: "About" }, { href: "/help#contact", label: "Contact" }, { href: "/help", label: "FAQ" }] },
  { title: "Legal", links: legalPages.map((p) => ({ href: `/legal/${p.slug}`, label: p.title })) },
];

export function Footer() {
  return (
    <footer className="border-t border-line bg-surface/40">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-x-6 gap-y-10 px-5 py-14 md:grid-cols-[1.4fr_repeat(3,1fr)] md:gap-12 md:py-16">
        <div className="col-span-2 md:col-span-1">
          <Logo />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-fg-dim">
            Learn to trade on live market prices, with virtual money.
          </p>
          <a href={`mailto:${site.email}`} className="mt-4 inline-block text-sm text-fg-dim hover:text-fg">
            {site.email}
          </a>
        </div>
        {columns.map((col) => (
          <div key={col.title}>
            <h3 className="text-sm font-medium">{col.title}</h3>
            <ul className="mt-4 space-y-3">
              {col.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-sm text-fg-dim transition-colors hover:text-fg">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto w-full max-w-6xl px-5 py-8">
          <p className="max-w-4xl text-xs leading-relaxed text-fg-mute">{SIMULATOR_NOTICE}</p>
          <p className="mt-4 pb-20 text-xs text-fg-mute md:pb-0">© {new Date().getFullYear()} {site.name}</p>
        </div>
      </div>
    </footer>
  );
}
