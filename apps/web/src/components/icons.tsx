/** Small stroke icons for feature cards (24px grid, currentColor). */
const paths = {
  pulse: "M3 12h4l2.5-6 5 12 2.5-6H21",
  candles: "M7 4v16M7 8h-2v8h2M7 8h2v8H7M17 4v16M17 6h-2v6h2M17 6h2v6h-2",
  orders: "M4 7h16M4 12h10M4 17h7M18 14l2 2-2 2M20 16h-5",
  gauge: "M12 14l4-4M4.9 19a9 9 0 1 1 14.2 0",
  layers: "M12 3 3 8l9 5 9-5-9-5ZM3 13l9 5 9-5",
  chat: "M4 5h16v11H9l-5 4V5ZM8 10h8",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={paths[name]} />
    </svg>
  );
}
