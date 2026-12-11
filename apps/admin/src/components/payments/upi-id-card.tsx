"use client";

import { useMutation, useQuery } from "convex/react";
import { Bitcoin, ImageUp, Landmark, Loader2, Pencil, Smartphone, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/common/action-dialog";
import { CopyId } from "@/components/common/copy-id";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type Id } from "@/lib/convex";
import { errorMessage } from "@/lib/errors";

const VPA_RE = /^[\w.-]{2,256}@[a-zA-Z][\w.-]{1,63}$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_NO_RE = /^\d{9,18}$/;

type Bank = { holder: string; accountNumber: string; ifsc: string; bankName: string; branch: string };
const EMPTY_BANK: Bank = { holder: "", accountNumber: "", ifsc: "", bankName: "", branch: "" };

const CRYPTO_NETWORKS = ["TRC20", "BEP20", "ERC20"] as const;
const cryptoAddressOk = (network: string, address: string) =>
  network === "TRC20" ? /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address) : /^0x[0-9a-fA-F]{40}$/.test(address);

const SOURCE_LABEL = { admin: "Set in admin", env: "From UPI_VPA env", default: "Built-in default" } as const;

/** The UPI ID every new payment goes to, with a Change button for admins who manage settings. */
export function UpiIdCard() {
  const me = useMe();
  const s = useQuery(api.admin.payments.upiSettings);
  const save = useMutation(api.admin.payments.setUpi);
  const saveRate = useMutation(api.admin.payments.setDepositRate);
  const saveWithdrawRate = useMutation(api.admin.payments.setWithdrawRate);
  const [rateOpen, setRateOpen] = useState(false);
  const [rate, setRate] = useState("");
  const [wRateOpen, setWRateOpen] = useState(false);
  const [wRate, setWRate] = useState("");
  const [open, setOpen] = useState(false);
  const [vpa, setVpa] = useState("");
  const [payee, setPayee] = useState("");
  const getUploadUrl = useMutation(api.admin.payments.generateQrUploadUrl);
  const setQr = useMutation(api.admin.payments.setUpiQr);
  const setCryptoQr = useMutation(api.admin.payments.setCryptoQr);
  const fileRef = useRef<HTMLInputElement>(null);
  const cryptoFileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [cryptoUploading, setCryptoUploading] = useState(false);
  const saveBank = useMutation(api.admin.payments.setBankAccount);
  const [bankOpen, setBankOpen] = useState(false);
  const [bank, setBank] = useState<Bank>(EMPTY_BANK);
  const saveCrypto = useMutation(api.admin.payments.setCryptoDeposit);
  const [cryptoOpen, setCryptoOpen] = useState(false);
  const [cryptoNetwork, setCryptoNetwork] = useState<string>("TRC20");
  const [cryptoAddress, setCryptoAddress] = useState("");
  const cryptoOk = cryptoAddressOk(cryptoNetwork, cryptoAddress.trim());
  const setField = (k: keyof Bank) => (e: React.ChangeEvent<HTMLInputElement>) => setBank((b) => ({ ...b, [k]: e.target.value }));

  /** Uploads a QR image to storage and saves it with `save` (the UPI QR or the crypto QR). */
  const uploadQrTo = async (
    file: File,
    save: (a: { storageId: Id<"_storage"> }) => Promise<null>,
    setBusy: (b: boolean) => void,
    input: React.RefObject<HTMLInputElement | null>,
    done: string,
  ) => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return toast.error("Choose a PNG or JPG image.");
    if (file.size > 5 * 1024 * 1024) return toast.error("The QR image must be 5 MB or smaller.");
    setBusy(true);
    try {
      const url = await getUploadUrl();
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      if (!res.ok) throw new Error(`Upload failed (${res.status})`);
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await save({ storageId });
      toast.success(done);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  const uploadQr = (file: File) => uploadQrTo(file, setQr, setUploading, fileRef, "Payment QR updated");
  const uploadCryptoQr = (file: File) => uploadQrTo(file, setCryptoQr, setCryptoUploading, cryptoFileRef, "Crypto QR updated");
  const canEdit = me.can("settings.manage");
  const vpaOk = VPA_RE.test(vpa.trim());
  const payeeOk = payee.trim().length >= 2 && payee.trim().length <= 50;
  const rateValid = (r: string) => /^\d{1,4}(\.\d{1,2})?$/.test(r.trim()) && Number(r) >= 1 && Number(r) <= 1000;
  const rateOk = rateValid(rate);
  const wRateOk = rateValid(wRate);
  const bankClean: Bank = {
    holder: bank.holder.trim(),
    accountNumber: bank.accountNumber.replace(/\s/g, ""),
    ifsc: bank.ifsc.replace(/\s/g, "").toUpperCase(),
    bankName: bank.bankName.trim(),
    branch: bank.branch.trim(),
  };
  const bankErr = {
    holder: bankClean.holder.length < 2 || bankClean.holder.length > 80,
    accountNumber: !ACCOUNT_NO_RE.test(bankClean.accountNumber),
    ifsc: !IFSC_RE.test(bankClean.ifsc),
    bankName: bankClean.bankName.length < 2 || bankClean.bankName.length > 80,
    branch: bankClean.branch.length < 2 || bankClean.branch.length > 120,
  };
  const bankOk = !Object.values(bankErr).some(Boolean);

  if (s === undefined) return <Skeleton className="mb-4 h-20 rounded-lg" />;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border bg-card px-4 py-3">
      <Smartphone className="size-5 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="text-xs text-muted-foreground">Payments go to</div>
        <div className="flex flex-wrap items-center gap-2">
          {s.vpa ? <CopyId value={s.vpa} short={false} /> : <span className="text-sm text-destructive">UPI is off</span>}
          {s.payee && <span className="text-sm text-muted-foreground">· {s.payee}</span>}
          <Badge variant="outline">{SOURCE_LABEL[s.source]}</Badge>
        </div>
        <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          Deposit rate <span className="font-mono text-foreground">₹{s.inrPerUsd} = $1</span>
          {canEdit && (
            <button
              type="button"
              className="text-primary underline-offset-4 hover:underline"
              onClick={() => {
                setRate(s.inrPerUsd);
                setRateOpen(true);
              }}
            >
              Change
            </button>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
          Withdrawal rate <span className="font-mono text-foreground">$1 = ₹{s.withdrawInrPerUsd}</span>
          {!s.withdrawRateSet && <span>(same as deposit until set)</span>}
          {canEdit && (
            <button
              type="button"
              className="text-primary underline-offset-4 hover:underline"
              onClick={() => {
                setWRate(s.withdrawInrPerUsd);
                setWRateOpen(true);
              }}
            >
              Change
            </button>
          )}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Landmark className="size-3.5" />
          Bank account
          {s.bank ? (
            <span className="font-mono text-foreground">
              {s.bank.bankName} · A/c {s.bank.accountNumber} · IFSC {s.bank.ifsc} · {s.bank.branch} · {s.bank.holder}
            </span>
          ) : (
            <span>not set (the app shows only UPI)</span>
          )}
          {canEdit && (
            <button
              type="button"
              className="text-primary underline-offset-4 hover:underline"
              onClick={() => {
                setBank(s.bank ?? EMPTY_BANK);
                setBankOpen(true);
              }}
            >
              {s.bank ? "Change" : "Add"}
            </button>
          )}
          {canEdit && s.bank && (
            <button
              type="button"
              className="text-destructive underline-offset-4 hover:underline"
              onClick={() => void saveBank({ bank: null }).then(() => toast.success("Bank account removed"), (e) => toast.error(errorMessage(e)))}
            >
              Remove
            </button>
          )}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Bitcoin className="size-3.5" />
          Crypto (USDT)
          {s.crypto ? (
            <span className="font-mono text-foreground">
              {s.crypto.network} · {s.crypto.address}
            </span>
          ) : (
            <span>not set (the app hides crypto deposits)</span>
          )}
          {canEdit && (
            <button
              type="button"
              className="text-primary underline-offset-4 hover:underline"
              onClick={() => {
                setCryptoNetwork(s.crypto?.network ?? "TRC20");
                setCryptoAddress(s.crypto?.address ?? "");
                setCryptoOpen(true);
              }}
            >
              {s.crypto ? "Change" : "Add"}
            </button>
          )}
          {canEdit && s.crypto && (
            <button
              type="button"
              className="text-destructive underline-offset-4 hover:underline"
              onClick={() => void saveCrypto({ crypto: null }).then(() => toast.success("Crypto deposits turned off"), (e) => toast.error(errorMessage(e)))}
            >
              Remove
            </button>
          )}
        </div>
        {s.crypto && (
          <div className="mt-1.5 flex flex-wrap items-center gap-3 pl-5 text-xs text-muted-foreground">
            {s.cryptoQrUrl ? (
              <a href={s.cryptoQrUrl} target="_blank" rel="noreferrer" title="Open full size">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed Convex storage URL */}
                <img src={s.cryptoQrUrl} alt="Crypto deposit QR" className="size-12 rounded border bg-white object-contain" />
              </a>
            ) : (
              <span>Crypto QR: built from the address (upload your exchange&rsquo;s QR to show it instead)</span>
            )}
            {canEdit && (
              <>
                <input ref={cryptoFileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && void uploadCryptoQr(e.target.files[0])} />
                <Button size="sm" variant="outline" disabled={cryptoUploading} onClick={() => cryptoFileRef.current?.click()}>
                  {cryptoUploading ? <Loader2 className="animate-spin" /> : <ImageUp />} {s.cryptoQrUrl ? "Replace crypto QR" : "Upload crypto QR"}
                </Button>
                {s.cryptoQrUrl && (
                  <Button size="sm" variant="ghost" disabled={cryptoUploading} onClick={() => void setCryptoQr({ storageId: null }).then(() => toast.success("Crypto QR removed"), (e) => toast.error(errorMessage(e)))}>
                    <Trash2 /> Remove
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      <div className="flex items-center gap-3">
        {s.qrUrl ? (
          <a href={s.qrUrl} target="_blank" rel="noreferrer" title="Open full size">
            {/* eslint-disable-next-line @next/next/no-img-element -- signed Convex storage URL */}
            <img src={s.qrUrl} alt="Payment QR" className="size-16 rounded border bg-white object-contain" />
          </a>
        ) : (
          <span className="text-xs text-muted-foreground">No QR</span>
        )}
        {canEdit && (
          <div className="flex flex-col gap-1">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && void uploadQr(e.target.files[0])} />
            <Button size="sm" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? <Loader2 className="animate-spin" /> : <ImageUp />} {s.qrUrl ? "Replace QR" : "Upload QR"}
            </Button>
            {s.qrUrl && (
              <Button size="sm" variant="ghost" disabled={uploading} onClick={() => void setQr({ storageId: null }).then(() => toast.success("Payment QR removed"), (e) => toast.error(errorMessage(e)))}>
                <Trash2 /> Remove
              </Button>
            )}
          </div>
        )}
      </div>
      {canEdit && (
        <Button
          variant="outline"
          onClick={() => {
            setVpa(s.vpa ?? "");
            setPayee(s.payee ?? "XN Markets");
            setOpen(true);
          }}
        >
          <Pencil /> Change UPI ID
        </Button>
      )}
      <ActionDialog
        open={rateOpen}
        onOpenChange={setRateOpen}
        title="Change the deposit rate"
        description="How many rupees buy $1 of balance. Users pay the rupees they enter and get this many dollars. Applies to deposits started from now on; ones already started keep their amount."
        preview={rateOk ? <>₹1,000 will credit <b>${(Math.floor((1000 / Number(rate)) * 100) / 100).toFixed(2)}</b>.</> : null}
        confirmLabel="Save rate"
        disabled={!rateOk}
        requireReason={false}
        reasonLabel="Note (optional, saved in the audit log)"
        reasonPlaceholder="e.g. Updated to today's rate"
        onConfirm={(reason) => saveRate({ inrPerUsd: rate.trim(), ...(reason ? { reason } : {}) })}
        successMessage="Deposit rate updated"
      >
        <div className="space-y-1.5">
          <Label htmlFor="deposit-rate">Rupees per $1</Label>
          <div className="relative">
            <span className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground">₹</span>
            <Input id="deposit-rate" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ""))} placeholder="85" className="num pl-7" inputMode="decimal" />
          </div>
          {rate.trim() !== "" && !rateOk && <p className="text-xs text-destructive">Enter a number between 1 and 1000, like 85 or 84.50.</p>}
        </div>
      </ActionDialog>
      <ActionDialog
        open={wRateOpen}
        onOpenChange={setWRateOpen}
        title="Change the withdrawal rate"
        description="How many rupees each $1 withdrawn is worth. The app shows users the rupee amount before they confirm, and the withdrawal records it at this rate. Applies to withdrawals made from now on."
        preview={wRateOk ? <>A $100 withdrawal will be worth <b>₹{(Math.floor(100 * Number(wRate) * 100) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</b>.</> : null}
        confirmLabel="Save rate"
        disabled={!wRateOk}
        requireReason={false}
        reasonLabel="Note (optional, saved in the audit log)"
        reasonPlaceholder="e.g. Updated to today's rate"
        onConfirm={(reason) => saveWithdrawRate({ inrPerUsd: wRate.trim(), ...(reason ? { reason } : {}) })}
        successMessage="Withdrawal rate updated"
      >
        <div className="space-y-1.5">
          <Label htmlFor="withdraw-rate">Rupees per $1 withdrawn</Label>
          <div className="relative">
            <span className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground">₹</span>
            <Input id="withdraw-rate" value={wRate} onChange={(e) => setWRate(e.target.value.replace(/[^\d.]/g, ""))} placeholder="83" className="num pl-7" inputMode="decimal" />
          </div>
          {wRate.trim() !== "" && !wRateOk && <p className="text-xs text-destructive">Enter a number between 1 and 1000, like 83 or 82.50.</p>}
        </div>
      </ActionDialog>
      <ActionDialog
        open={bankOpen}
        onOpenChange={setBankOpen}
        title={s.bank ? "Change the bank account" : "Add a bank account"}
        description="Shown in the app under the UPI ID (“Show bank account details”), so users can pay by NEFT / IMPS / RTGS. They submit the transfer’s reference number like a UTR, and you check it against this account’s statement."
        preview={bankOk ? <>Users will pay into <b className="font-mono">A/c {bankClean.accountNumber}</b> at {bankClean.bankName}, IFSC <b className="font-mono">{bankClean.ifsc}</b>.</> : null}
        confirmLabel="Save bank account"
        disabled={!bankOk}
        requireReason={false}
        reasonLabel="Note (optional, saved in the audit log)"
        reasonPlaceholder="e.g. Added the current account"
        onConfirm={(reason) => saveBank({ bank: bankClean, ...(reason ? { reason } : {}) })}
        successMessage="Bank account saved"
      >
        <div className="space-y-1.5">
          <Label htmlFor="bank-holder">Account holder name</Label>
          <Input id="bank-holder" value={bank.holder} onChange={setField("holder")} placeholder="XN Markets Pvt Ltd" maxLength={80} autoComplete="off" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bank-number">Account number</Label>
          <Input id="bank-number" value={bank.accountNumber} onChange={(e) => setBank((b) => ({ ...b, accountNumber: e.target.value.replace(/[^\d]/g, "") }))} placeholder="50100123456789" className="font-mono" inputMode="numeric" maxLength={18} autoComplete="off" />
          {bank.accountNumber !== "" && bankErr.accountNumber && <p className="text-xs text-destructive">9–18 digits.</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bank-ifsc">IFSC code</Label>
          <Input id="bank-ifsc" value={bank.ifsc} onChange={(e) => setBank((b) => ({ ...b, ifsc: e.target.value.toUpperCase() }))} placeholder="HDFC0001234" className="font-mono" maxLength={11} autoComplete="off" />
          {bank.ifsc !== "" && bankErr.ifsc && <p className="text-xs text-destructive">11 characters, like HDFC0001234 (the 5th is a zero).</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bank-name">Bank name</Label>
          <Input id="bank-name" value={bank.bankName} onChange={setField("bankName")} placeholder="HDFC Bank" maxLength={80} autoComplete="off" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bank-branch">Branch</Label>
          <Input id="bank-branch" value={bank.branch} onChange={setField("branch")} placeholder="Andheri East, Mumbai" maxLength={120} autoComplete="off" />
        </div>
      </ActionDialog>
      <ActionDialog
        open={cryptoOpen}
        onOpenChange={setCryptoOpen}
        title={s.crypto ? "Change the crypto deposit address" : "Add a crypto deposit address"}
        description="Users see this USDT address (with a QR — the one you upload, or one built from the address) under Deposit → Crypto. They send USDT, then submit the amount, transaction hash and a screenshot; you check the hash on the block explorer and approve it here. 1 USDT credits $1."
        preview={cryptoOk ? <>Users will send USDT on <b>{cryptoNetwork}</b> to <b className="font-mono break-all">{cryptoAddress.trim()}</b>.</> : null}
        confirmLabel="Save address"
        disabled={!cryptoOk}
        requireReason={false}
        reasonLabel="Note (optional, saved in the audit log)"
        reasonPlaceholder="e.g. Binance USDT TRC20 deposit address"
        onConfirm={(reason) => saveCrypto({ crypto: { network: cryptoNetwork, address: cryptoAddress.trim() }, ...(reason ? { reason } : {}) })}
        successMessage="Crypto deposit address saved"
      >
        <div className="space-y-1.5">
          <Label>Network</Label>
          <div className="flex gap-2">
            {CRYPTO_NETWORKS.map((n) => (
              <Button key={n} type="button" size="sm" variant={cryptoNetwork === n ? "default" : "outline"} onClick={() => setCryptoNetwork(n)}>
                {n}
              </Button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="crypto-address">USDT address</Label>
          <Input id="crypto-address" value={cryptoAddress} onChange={(e) => setCryptoAddress(e.target.value)} placeholder={cryptoNetwork === "TRC20" ? "T…" : "0x…"} className="font-mono" autoComplete="off" />
          {cryptoAddress.trim() !== "" && !cryptoOk && (
            <p className="text-xs text-destructive">{cryptoNetwork === "TRC20" ? "A TRC20 address starts with T and is 34 characters." : "A BEP20 / ERC20 address starts with 0x and is 42 characters."}</p>
          )}
          <p className="text-xs text-muted-foreground">Double-check it: money sent to a wrong address can’t be recovered.</p>
        </div>
      </ActionDialog>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title="Change the UPI ID"
        description="Every new “Pay with UPI” in the app goes to this UPI ID. Orders already waiting for a UTR keep the ID they were shown. If you also show a payment QR, upload the QR for this same UPI ID. Test it with a ₹1 payment after changing it."
        preview={vpaOk ? <>New payments will go to <b className="font-mono">{vpa.trim()}</b>.</> : null}
        confirmLabel="Save UPI ID"
        disabled={!vpaOk || !payeeOk}
        requireReason={false}
        reasonLabel="Note (optional, saved in the audit log)"
        reasonPlaceholder="e.g. Switched to the PhonePe business account"
        onConfirm={(reason) => save({ vpa: vpa.trim(), payee: payee.trim(), ...(reason ? { reason } : {}) })}
        successMessage="UPI ID updated"
      >
        <div className="space-y-1.5">
          <Label htmlFor="upi-vpa">UPI ID</Label>
          <Input id="upi-vpa" value={vpa} onChange={(e) => setVpa(e.target.value)} placeholder="9876543210@ybl" className="font-mono" autoComplete="off" />
          {vpa.trim() !== "" && !vpaOk && <p className="text-xs text-destructive">A UPI ID looks like name@ybl or 9876543210@paytm.</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="upi-payee">Payee name</Label>
          <Input id="upi-payee" value={payee} onChange={(e) => setPayee(e.target.value)} placeholder="XN Markets" maxLength={50} />
          <p className="text-xs text-muted-foreground">Sent with the payment link. Some UPI apps show the bank account holder’s name instead.</p>
        </div>
      </ActionDialog>
    </div>
  );
}
