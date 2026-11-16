/** The XN mark plus wordmark, inlined so it stays crisp and themeable. */
export function Logo({ className = "h-8" }: { className?: string }) {
  return (
    <svg viewBox="-6 -6 124 82" className={className} role="img" aria-label="XN Markets">
      <defs>
        <linearGradient id="xn-gold-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFE25C" />
          <stop offset="0.55" stopColor="#F7BC0A" />
          <stop offset="1" stopColor="#DB9A00" />
        </linearGradient>
      </defs>
      <path d="M0 0 L19 24 L0 24 Z" fill="#FFFFFF" />
      <path d="M0 24 L19 24 L0 48 Z" fill="#CFCFD4" />
      <path
        d="M24 0 H38 L70 48 H56 Z M56 0 H70 L38 48 H24 Z M74 0 H86 V48 H74 Z M100 0 H112 V48 H100 Z M74 0 H88 L112 48 H98 Z"
        fill="url(#xn-gold-grad)"
      />
      <text
        x="0"
        y="70"
        fill="#EDF0F5"
        fontSize="15"
        fontFamily="Inter, system-ui, sans-serif"
        letterSpacing="3.4"
      >
        MARKETS
      </text>
    </svg>
  );
}
