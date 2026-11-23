"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { nav, site } from "@/lib/site";
import { Logo } from "./logo";
import { DownloadIcon } from "./ui";

export function Header() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Lock page scroll while the full-screen menu is open.
  useEffect(() => {
    document.documentElement.style.overflow = open ? "hidden" : "";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);

  const solid = scrolled || open;

  return (
    <>
      <header
        className={`sticky top-0 z-50 transition-[background-color,border-color,backdrop-filter] duration-300 ${
          solid ? "border-b border-line/70 bg-ink/85 backdrop-blur-xl" : "border-b border-transparent bg-transparent"
        }`}
      >
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-6 px-5">
          <Logo />

          <nav className="hidden items-center gap-1 md:flex">
            {nav.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative rounded-lg px-3 py-2 text-sm transition-colors ${active ? "text-fg" : "text-fg-dim hover:text-fg"}`}
                >
                  {item.label}
                  {active ? <span className="absolute inset-x-3 -bottom-[13px] h-0.5 rounded-full bg-accent" /> : null}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/download"
              className="hidden items-center gap-2 rounded-xl bg-accent-strong px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent sm:inline-flex"
            >
              <DownloadIcon />
              Download
            </Link>
            <button
              type="button"
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              aria-controls="mobile-menu"
              onClick={() => setOpen((v) => !v)}
              className="grid h-11 w-11 place-items-center rounded-xl border border-line-strong bg-surface/60 active:scale-95 md:hidden"
            >
              <span className="relative block h-3.5 w-5">
                <span className={`absolute left-0 h-0.5 w-5 rounded bg-fg transition-all duration-300 ${open ? "top-1.5 rotate-45" : "top-0"}`} />
                <span className={`absolute top-1.5 left-0 h-0.5 w-5 rounded bg-fg transition-opacity duration-200 ${open ? "opacity-0" : ""}`} />
                <span className={`absolute left-0 h-0.5 w-5 rounded bg-fg transition-all duration-300 ${open ? "top-1.5 -rotate-45" : "top-3"}`} />
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Full-screen phone menu */}
      <div
        id="mobile-menu"
        className={`fixed inset-0 top-16 z-40 flex flex-col bg-ink px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] transition-[opacity,visibility] duration-300 md:hidden ${
          open ? "visible opacity-100" : "invisible opacity-0"
        }`}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a")) setOpen(false);
        }}
      >
        <nav className="flex-1">
          {[{ href: "/", label: "Home" }, ...nav, { href: "/about", label: "About" }].map((item, i) => (
            <Link
              key={item.href}
              href={item.href}
              style={{ transitionDelay: open ? `${60 + i * 40}ms` : "0ms" }}
              className={`flex items-center justify-between border-b border-line py-4 text-2xl font-semibold tracking-tight transition-all duration-500 ${
                open ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
              } ${pathname === item.href ? "text-accent" : "text-fg"}`}
            >
              {item.label}
              <span className="text-lg text-fg-mute">→</span>
            </Link>
          ))}
        </nav>
        <Link
          href="/download"
          className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-accent-strong text-base font-semibold text-white active:scale-[0.98]"
        >
          <DownloadIcon className="h-5 w-5" />
          Download for Android
        </Link>
        <p className="mt-3 text-center text-xs text-fg-mute">
          v{site.apkVersion} · Free · Practice trading with virtual funds
        </p>
      </div>
    </>
  );
}
