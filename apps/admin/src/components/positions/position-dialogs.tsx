"use client";

import type { CustomSpread } from "@protrade/shared";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { VirtualUsd } from "@/components/common/money";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Board } from "@/hooks/use-board";
import { api, type Id } from "@/lib/convex";

/** What the dialogs need to know about a position (an open one, or a closed trade for corrections). */
export type PositionTarget = {
  /** Null for a closed trade. */
  id: Id<"positions"> | null;
  ticket: string;
  accountId: Id<"accounts">;
  accountNumber: string;
  symbol: string;
  side: "buy" | "sell";
  lots: string;
  openPrice: string;
  sl: string | null;
  tp: string | null;
  margin: string;
  swap: string;
  commission: string;
  accountType: "standard" | "zero" | "raw";
  /** The client's own spread on this symbol, which the position is valued and closed at. */
  spread: CustomSpread | null;
  // KEEP (Flip side): set from the server; the Flip side button only shows when it's true.
  /** Flip side is allowed (Demo account, or any account on a test server). */
  flippable?: boolean;
};

export type PositionAction = "stops" | "partial" | "close" | "emergency" | "reverse" | "flip" | "correct";

export const CORRECTION_LABEL = {
  entry_price: "Entry price",
  volume: "Volume / lot size",
  swap: "Swap adjustment",
  commission: "Commission adjustment",
  pnl: "Profit / loss adjustment",
} as const;
export type CorrectionKind = keyof typeof CORRECTION_LABEL;

const LEDGER_KINDS: CorrectionKind[] = ["swap", "commission", "pnl"];

/** Before → after, used in every preview. */
export function BeforeAfter({ rows }: { rows: Array<[string, React.ReactNode, React.ReactNode]> }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-xs text-muted-foreground">
          <th className="text-left font-normal" />
          <th className="text-right font-normal">Before</th>
          <th className="text-right font-normal">After</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, before, after]) => (
          <tr key={label}>
            <td className="py-0.5 text-muted-foreground">{label}</td>
            <td className="num py-0.5 text-right">{before}</td>
            <td className="num py-0.5 text-right font-medium">{after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PositionDialogs({ target, action, onClose, board }: { target: PositionTarget; action: PositionAction; onClose: () => void; board: Board | undefined }) {
  const modify = useMutation(api.admin.positions.modifyStops);
  const partial = useMutation(api.admin.positions.partialClose);
  const close = useMutation(api.admin.users.forceClose);
  const emergency = useMutation(api.admin.positions.emergencyClose);
  const reverse = useMutation(api.admin.positions.reverse);
  // KEEP (Flip side): used by the "flip" dialog below.
  const flip = useMutation(api.admin.positions.flipSide);
  const request = useMutation(api.admin.positions.requestCorrection);
  const [sl, setSl] = useState(target.sl ?? "");
  const [tp, setTp] = useState(target.tp ?? "");
  const [lots, setLots] = useState("");
  const [kind, setKind] = useState<CorrectionKind>(target.id ? "entry_price" : "pnl");
  const [value, setValue] = useState("");
  const [reference, setReference] = useState("");
  const price = board?.price(target) ?? null;
  const pnl = board?.pnl(target) ?? null;
  const label = `${target.side.toUpperCase()} ${target.lots} ${target.symbol} #${target.ticket}`;
  const common = { open: true, onOpenChange: (o: boolean) => !o && onClose() };

  if (action === "stops" && target.id) {
    return (
      <ActionDialog
        {...common}
        title={`SL / TP · ${label}`}
        description="Leave a box empty to remove that stop. Validated against the live price and the symbol's stop level; the client is notified."
        confirmLabel="Save SL / TP"
        preview={<BeforeAfter rows={[["Stop loss", target.sl ?? "—", sl.trim() || "—"], ["Take profit", target.tp ?? "—", tp.trim() || "—"]]} />}
        onConfirm={(reason) => modify({ positionId: target.id!, sl: sl.trim() || null, tp: tp.trim() || null, reason })}
        successMessage="SL / TP updated"
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="pos-sl">Stop loss</Label>
            <Input id="pos-sl" value={sl} onChange={(e) => setSl(e.target.value.replace(/[^\d.]/g, ""))} placeholder="none" className="num" inputMode="decimal" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pos-tp">Take profit</Label>
            <Input id="pos-tp" value={tp} onChange={(e) => setTp(e.target.value.replace(/[^\d.]/g, ""))} placeholder="none" className="num" inputMode="decimal" />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Current price {price ?? "—"}</p>
      </ActionDialog>
    );
  }

  if (action === "partial" && target.id) {
    const ok = /^\d+(\.\d{1,2})?$/.test(lots) && Number(lots) > 0 && Number(lots) < Number(target.lots);
    const rest = ok ? (Number(target.lots) - Number(lots)).toFixed(2) : null;
    return (
      <ActionDialog
        {...common}
        title={`Partial close · ${label}`}
        description="Closes the volume you enter at the live price through the normal execution process. The rest stays open under the same ticket."
        confirmLabel="Close volume"
        destructive
        disabled={!ok}
        preview={
          ok ? (
            <>
              <BeforeAfter rows={[["Open volume", target.lots, rest]]} />
              <p className="mt-1 text-xs text-muted-foreground">
                Closes {lots} lots at ≈{price ?? "—"}; the result is shown once filled.
              </p>
            </>
          ) : null
        }
        onConfirm={(reason) => partial({ positionId: target.id!, lots, reason })}
        successMessage={(r) => {
          const x = r as { closePrice: string; profit: string; remaining: string };
          return `Filled at ${x.closePrice} · P/L $${x.profit} · ${x.remaining} lots still open`;
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="pos-lots">Lots to close (of {target.lots})</Label>
          <Input id="pos-lots" value={lots} onChange={(e) => setLots(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0.10" className="num" inputMode="decimal" autoFocus />
        </div>
      </ActionDialog>
    );
  }

  if (action === "close" && target.id) {
    return (
      <ActionDialog
        {...common}
        title={`Close · ${label}`}
        destructive
        confirmLabel="Close position"
        preview={
          <>
            Closes the whole position at the live price ({price ?? "—"}); floating P/L now <VirtualUsd value={pnl} pnl />. The actual fill is recorded and the client notified.
          </>
        }
        onConfirm={(reason) => close({ accountId: target.accountId, positionId: target.id!, reason })}
        successMessage={(r) => `Filled at ${(r as { closePrice: string }).closePrice}`}
      />
    );
  }

  if (action === "emergency" && target.id) {
    return (
      <ActionDialog
        {...common}
        title={`Force close · ${label}`}
        description="Emergency close: at the live price when there is one, otherwise at the last valid quote (market closed or feed stale). Use only when a normal close isn't possible."
        destructive
        confirmText="FORCE CLOSE"
        confirmLabel="Force close"
        preview={<>Last price {price ?? "—"}; floating P/L <VirtualUsd value={pnl} pnl />.</>}
        onConfirm={(reason) => emergency({ positionId: target.id!, reason })}
        successMessage={(r) => {
          const x = r as { closePrice: string; profit: string; live: boolean };
          return `Closed at ${x.closePrice} (${x.live ? "live price" : "last valid quote"}) · P/L $${x.profit}`;
        }}
      />
    );
  }

  if (action === "reverse" && target.id) {
    const opposite = target.side === "buy" ? "SELL" : "BUY";
    return (
      <ActionDialog
        {...common}
        title={`Reverse · ${label}`}
        description="Switches this same position to the other side. Ticket, entry price, volume and open time stay the same, so it carries on instead of starting over. SL / TP are cleared."
        destructive
        requireReason={false}
        confirmText="REVERSE"
        confirmLabel="Reverse"
        preview={<BeforeAfter rows={[["Side", target.side.toUpperCase(), opposite], ["Entry price", target.openPrice, target.openPrice], ["Volume", target.lots, target.lots], ["Ticket", target.ticket, target.ticket]]} />}
        onConfirm={() => reverse({ positionId: target.id! })}
        successMessage={() => `#${target.ticket} is now ${opposite} at ${target.openPrice}`}
      />
    );
  }

  // KEEP (Flip side): the confirmation dialog for Flip side.
  if (action === "flip" && target.id && target.flippable) {
    const opposite = target.side === "buy" ? "SELL" : "BUY";
    return (
      <ActionDialog
        {...common}
        title={`Flip side · ${label}`}
        description="Demo accounts, or any account on the test server. Switches this position to the other side at the same entry price and volume, so its running profit or loss changes sign. SL / TP are cleared. The client is notified and it's recorded in the audit log."
        destructive
        confirmText="FLIP"
        confirmLabel="Flip side"
        preview={<BeforeAfter rows={[["Side", target.side.toUpperCase(), opposite], ["Entry price", target.openPrice, target.openPrice], ["Volume", target.lots, target.lots], ["SL / TP", `${target.sl ?? "—"} / ${target.tp ?? "—"}`, "— / —"]]} />}
        onConfirm={(reason) => flip({ positionId: target.id!, reason })}
        successMessage={() => `#${target.ticket} is now ${opposite} at ${target.openPrice}`}
      />
    );
  }

  // Correction request.
  const kinds = (Object.keys(CORRECTION_LABEL) as CorrectionKind[]).filter((k) => target.id || LEDGER_KINDS.includes(k));
  const ledgerKind = LEDGER_KINDS.includes(kind);
  const valueOk = ledgerKind ? /^-?\d+(\.\d{1,2})?$/.test(value.trim()) && Number(value) !== 0 : /^\d+(\.\d+)?$/.test(value.trim()) && Number(value) > 0;
  const refOk = !ledgerKind || reference.trim().length >= 2;
  const current = kind === "entry_price" ? target.openPrice : kind === "volume" ? target.lots : kind === "swap" ? target.swap : kind === "commission" ? target.commission : null;
  return (
    <ActionDialog
      {...common}
      wide
      title={`Request a correction · ${label}`}
      description="Corrections are applied only after a second Master Admin approves them. The original execution stays on record; accounting adjustments post a new ledger entry against this ticket."
      confirmLabel="Submit for approval"
      disabled={!valueOk || !refOk}
      reasonLabel="Reason (mandatory, saved in the audit log)"
      preview={
        valueOk ? (
          <>
            {ledgerKind ? (
              <BeforeAfter rows={[[CORRECTION_LABEL[kind], current ?? "—", `${Number(value) > 0 ? "+" : "−"}$${Math.abs(Number(value)).toFixed(2)} ledger entry`]]} />
            ) : (
              <BeforeAfter rows={[[CORRECTION_LABEL[kind], current ?? "—", value.trim()]]} />
            )}
            <p className="mt-1 text-xs text-muted-foreground">Status after submitting: pending approval. Nothing changes for the client until it&apos;s approved.</p>
          </>
        ) : null
      }
      onConfirm={(reason) => request({ ticket: target.ticket, kind, value: value.trim(), reason, ...(reference.trim() ? { reference: reference.trim() } : {}) })}
      successMessage="Correction submitted for approval"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Correction</Label>
          <Select
            value={kind}
            onValueChange={(v) => {
              setKind(v as CorrectionKind);
              setValue("");
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {kinds.map((k) => (
                <SelectItem key={k} value={k}>
                  {CORRECTION_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="corr-value">{ledgerKind ? "Adjustment (USD, + credit / − debit)" : kind === "volume" ? "Corrected lots" : "Corrected entry price"}</Label>
          <Input id="corr-value" value={value} onChange={(e) => setValue(e.target.value.replace(ledgerKind ? /[^\d.-]/g : /[^\d.]/g, ""))} placeholder={ledgerKind ? "-4.20" : current ?? ""} className="num" inputMode="decimal" />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="corr-ref">Reference {ledgerKind ? "(required)" : "(optional)"}</Label>
          <Input id="corr-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="LP statement, ticket or report number" maxLength={120} />
        </div>
      </div>
      {kind === "volume" && <p className="text-xs text-muted-foreground">Margin is recalculated at the entry price and the opening commission is re-charged at the rate it opened with. An increase is refused if free margin isn&apos;t enough.</p>}
      {kind === "entry_price" && <p className="text-xs text-muted-foreground">The original fill price is kept as the position&apos;s original entry and in the execution log. Margin is recalculated.</p>}
    </ActionDialog>
  );
}

/** Toasts the per-position results of a bulk SL / TP change. */
export function reportBulk(res: Array<{ ticket: string; ok: boolean; message: string | null }>) {
  const ok = res.filter((r) => r.ok).length;
  const failed = res.filter((r) => !r.ok);
  if (failed.length === 0) toast.success(`SL / TP updated on ${ok} position${ok === 1 ? "" : "s"}`);
  else toast.warning(`Updated ${ok}, skipped ${failed.length}: ${failed.map((f) => `#${f.ticket} (${f.message})`).join("; ")}`, { duration: 12_000 });
}
