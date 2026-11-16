/**
 * A stylised illustration of the app's trading screen. It is decorative: the shapes stand in
 * for the real UI, and no number here is a market price.
 */
export function PhoneMock({ className = "" }: { className?: string }) {
  return (
    <div className={`relative ${className}`} aria-hidden>
      <div className="absolute inset-0 glow blur-2xl" />
      <div className="relative mx-auto w-[260px] rounded-[2.2rem] border border-line-strong bg-ink-2 p-3 shadow-2xl shadow-black/60">
        <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-line-strong" />
        <div className="overflow-hidden rounded-[1.5rem] border border-line bg-ink">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="font-mono text-xs tracking-wide text-fg-dim">XAUUSD</span>
            <span className="rounded-full bg-up/15 px-2 py-0.5 font-mono text-[10px] text-up">
              BUY / SELL
            </span>
          </div>

          <svg viewBox="0 0 240 120" className="h-32 w-full">
            <defs>
              <linearGradient id="mock-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#F7BC0A" stopOpacity="0.3" />
                <stop offset="1" stopColor="#F7BC0A" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path
              d="M0 90 L30 78 L60 86 L90 58 L120 66 L150 40 L180 48 L210 24 L240 30 L240 120 L0 120 Z"
              fill="url(#mock-fill)"
            />
            <path
              d="M0 90 L30 78 L60 86 L90 58 L120 66 L150 40 L180 48 L210 24 L240 30"
              fill="none"
              stroke="#F7BC0A"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>

          <div className="space-y-2 px-4 pb-4">
            {["EURUSD", "BTCUSD", "USOIL", "XAGUSD"].map((s, i) => (
              <div key={s} className="flex items-center justify-between border-b border-line/60 py-2 last:border-0">
                <span className="font-mono text-[11px] text-fg-dim">{s}</span>
                <span className="h-2 w-14 rounded-full bg-line-strong" />
                <span
                  className={`h-2 w-8 rounded-full ${i % 2 === 0 ? "bg-up/60" : "bg-down/60"}`}
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-line p-3">
            <div className="rounded-lg bg-down/15 py-2 text-center font-mono text-[11px] text-down">
              SELL
            </div>
            <div className="rounded-lg bg-up/15 py-2 text-center font-mono text-[11px] text-up">
              BUY
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
