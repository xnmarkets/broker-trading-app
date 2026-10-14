import { cn } from "@/lib/utils";

/** The ProTrade mark: rounded iris gradient square with a white trend arrow. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={cn("shrink-0", className)}>
      <defs>
        <linearGradient id="pt-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8A7BFF" />
          <stop offset="1" stopColor="#6F5CF6" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#pt-logo)" />
      <path d="M15 42 L27 30 L35 37 L49 22" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M40 22 H49 V31" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
