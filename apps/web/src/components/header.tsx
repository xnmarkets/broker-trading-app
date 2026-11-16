"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { nav } from "@/lib/site";
import { Logo } from "./logo";
import { DownloadIcon } from "./ui";

export function Header() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-50 border-b border-line/70 bg-ink/80 backdrop-blur-xl">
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
                className={`rounded-lg px-3 py-2 text-sm transition-colors ${
                  active ? "text-fg" : "text-fg-dim hover:text-fg"
                }`}
              >
                {item.label}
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
            onClick={() => setOpen((v) => !v)}
            className="grid h-10 w-10 place-items-center rounded-xl border border-line-strong md:hidden"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>

      {open ? (
        <nav className="border-t border-line bg-ink px-5 pt-2 pb-5 md:hidden" onClick={() => setOpen(false)}>
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="block border-b border-line/60 py-3.5 text-base text-fg-dim hover:text-fg"
            >
              {item.label}
            </Link>
          ))}
          <Link
            href="/download"
            className="mt-5 flex items-center justify-center gap-2 rounded-xl bg-accent-strong py-3 text-sm font-semibold text-white"
          >
            <DownloadIcon />
            Download for Android
          </Link>
        </nav>
      ) : null}
    </header>
  );
}
