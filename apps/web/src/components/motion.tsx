"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Turns on scroll-reveal for every [data-reveal] element on the page. Without JS (or with
 * reduced motion) nothing is hidden: the `reveal-ready` class is only added once this runs.
 */
export function RevealObserver() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const root = document.documentElement;
    root.classList.add("reveal-ready");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    const observe = () => document.querySelectorAll("[data-reveal]:not(.in)").forEach((el) => io.observe(el));
    observe();
    // Pick up elements rendered after client-side navigation.
    const mo = new MutationObserver(observe);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, []);
  return null;
}

/** Counts a number up when it scrolls into view: "$10,000", "1:500", "₹0" keep their prefix/suffix. */
export function CountUp({ value, className = "" }: { value: string; className?: string }) {
  const match = value.match(/^(.*?)([\d,]+)(\D*)$/);
  const ref = useRef<HTMLSpanElement>(null);
  const target = match ? Number(match[2].replace(/,/g, "")) : 0;
  const [n, setN] = useState(target);

  useEffect(() => {
    const el = ref.current;
    if (!el || !match || target === 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - start) / 1400);
        setN(Math.round(target * (1 - Math.pow(1 - p, 3))));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      setN(0);
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  if (!match) return <span className={className}>{value}</span>;
  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {match[1]}
      {match[2].includes(",") ? n.toLocaleString("en-US") : n}
      {match[3]}
    </span>
  );
}

/**
 * Horizontal swipe row on phones (scroll-snap, with position dots); a normal grid from `md` up.
 * Children are the cards; `cols` sets the desktop grid.
 */
export function SwipeRow({
  children,
  cols = "md:grid-cols-3",
  itemClass = "w-[82%] sm:w-[46%]",
}: {
  children: React.ReactNode[];
  cols?: string;
  itemClass?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      const items = Array.from(el.children) as HTMLElement[];
      const mid = el.scrollLeft + el.clientWidth / 2;
      let best = 0;
      items.forEach((it, i) => {
        if (Math.abs(it.offsetLeft + it.offsetWidth / 2 - mid) < Math.abs(items[best].offsetLeft + items[best].offsetWidth / 2 - mid)) best = i;
      });
      setActive(best);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div>
      <div
        ref={ref}
        className={`no-scrollbar -mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-5 px-5 pb-2 md:mx-0 md:grid md:gap-4 md:overflow-visible md:px-0 md:pb-0 ${cols}`}
      >
        {children.map((c, i) => (
          <div key={i} className={`shrink-0 snap-start md:w-auto ${itemClass}`}>
            {c}
          </div>
        ))}
      </div>
      <div className="mt-5 flex justify-center gap-1.5 md:hidden" aria-hidden>
        {children.map((_, i) => (
          <span
            key={i}
            className={`h-1.5 rounded-full transition-all duration-300 ${i === active ? "w-5 bg-accent" : "w-1.5 bg-line-strong"}`}
          />
        ))}
      </div>
    </div>
  );
}
