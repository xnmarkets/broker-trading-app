"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { DownloadIcon } from "./ui";

/** Phone-only bottom bar with the download button; slides in once the hero has scrolled away. */
export function StickyCta() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const nearBottom = window.innerHeight + window.scrollY > document.body.scrollHeight - 420;
      setShow(window.scrollY > 520 && !nearBottom);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [pathname]);

  if (pathname === "/download") return null;

  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-40 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-transform duration-300 md:hidden ${
        show ? "translate-y-0" : "translate-y-[120%]"
      }`}
    >
      <div className="flex items-center gap-3 rounded-2xl border border-line-strong bg-surface/90 p-2 pl-4 shadow-[0_-8px_30px_rgba(30,26,60,0.18)] backdrop-blur-xl">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">XN Markets</p>
          <p className="truncate text-xs text-fg-mute">Free · $10,000 virtual to start</p>
        </div>
        <Link
          href="/download"
          className="flex h-11 items-center gap-2 rounded-xl bg-accent-strong px-4 text-sm font-semibold text-white active:scale-[0.97]"
        >
          <DownloadIcon />
          Get app
        </Link>
      </div>
    </div>
  );
}
