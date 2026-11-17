import Link from "next/link";

/** The XN mark (from brand/xn-mark.svg) beside the name, as the app's header shows it. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`inline-flex items-center gap-2.5 ${className}`} aria-label="XN Markets home">
      <svg viewBox="-2 -2 116 52" className="h-5 w-auto" aria-hidden>
        <defs>
          <linearGradient id="xn-gold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#FFE25C" />
            <stop offset="0.55" stopColor="#F7BC0A" />
            <stop offset="1" stopColor="#C98A00" />
          </linearGradient>
        </defs>
        <path d="M0 0 L19 24 L0 24 Z" fill="#17191E" />
        <path d="M0 24 L19 24 L0 48 Z" fill="#5A5F6B" />
        <path
          d="M24 0 H38 L70 48 H56 Z M56 0 H70 L38 48 H24 Z M74 0 H86 V48 H74 Z M100 0 H112 V48 H100 Z M74 0 H88 L112 48 H98 Z"
          fill="url(#xn-gold)"
        />
      </svg>
      <span className="text-[17px] font-semibold tracking-tight">XN Markets</span>
    </Link>
  );
}
