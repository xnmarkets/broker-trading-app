import { cn } from "@/lib/utils";

// The XN Markets mark (white wedge + gold "XN") on a black rounded square. Source: brand/xn-icon.svg.
const X = "M24 0 H38 L70 48 H56 Z M56 0 H70 L38 48 H24 Z";
const N = "M74 0 H86 V48 H74 Z M100 0 H112 V48 H100 Z M74 0 H88 L112 48 H98 Z";

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={cn("shrink-0", className)}>
      <defs>
        <linearGradient id="xn-logo-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFE25C" />
          <stop offset="0.55" stopColor="#F7BC0A" />
          <stop offset="1" stopColor="#DB9A00" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="#000" />
      <g transform="translate(7 20.5) scale(0.446)">
        <path d="M0 0 L19 24 L0 24 Z" fill="#fff" />
        <path d="M0 24 L19 24 L0 48 Z" fill="#CFCFD4" />
        <path d={`${X} ${N}`} fill="url(#xn-logo-gold)" />
      </g>
    </svg>
  );
}
