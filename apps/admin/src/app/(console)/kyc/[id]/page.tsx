"use client";

import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, Check, FileText, ImageOff, RotateCcw, ShieldAlert, X } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  KYC_ADDRESS_DOCS,
  KYC_EMPLOYMENT_STATUSES,
  KYC_FUND_SOURCES,
  KYC_GENDERS,
  KYC_ID_TYPES,
  KYC_INCOME_RANGES,
  KYC_OCCUPATIONS,
  kycLabel,
} from "@protrade/shared";
import { ActionDialog } from "@/components/common/action-dialog";
import { KycBadge, StatusBadge } from "@/components/common/badges";
import { ExternalLink } from "@/components/common/external";
import { PageHeader } from "@/components/common/page-header";
import { ErrorState } from "@/components/common/states";
import { DateTime, RelativeTime } from "@/components/common/time";
import { AccountLink } from "@/components/users/account-link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type FunctionReturnType, type Id } from "@/lib/convex";
import { date, num } from "@/lib/format";

type Detail = NonNullable<FunctionReturnType<typeof api.admin.kyc.get>>;
type File = Detail["files"]["idFront"];

const REJECT_EXAMPLES = [
  "The ID photo is blurry or cut off.",
  "The name on the ID doesn't match the name you entered.",
  "The proof of address is older than 3 months.",
  "The document has expired.",
];

export default function KycReviewPage() {
  const { id } = useParams<{ id: string }>();
  const submissionId = id as Id<"kycSubmissions">;
  const s = useQuery(api.admin.kyc.get, { submissionId });
  const approve = useMutation(api.admin.kyc.approve);
  const reject = useMutation(api.admin.kyc.reject);
  const revoke = useMutation(api.admin.kyc.revoke);
  const [dialog, setDialog] = useState<"approve" | "reject" | "revoke" | null>(null);

  if (s === undefined)
    return (
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <Skeleton className="h-[560px]" />
        <Skeleton className="h-[560px]" />
      </div>
    );
  if (s === null)
    return (
      <ErrorState
        title="Submission not found"
        body="It may have been removed with an erased user."
        action={
          <Button variant="outline" asChild>
            <Link href="/kyc">Back to KYC</Link>
          </Button>
        }
      />
    );

  const r = s.row;
  const d = s.details;
  const idSpec = KYC_ID_TYPES.find((t) => t.value === d.idType);

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {d.fullName} <KycBadge status={r.status} short />
          </span>
        }
        description={
          <>
            Submitted <DateTime ms={r.submittedAt} /> by <AccountLink id={r.accountId} number={r.accountNumber} />
            {r.reviewedAt ? (
              <>
                {" "}
                · reviewed <RelativeTime ms={r.reviewedAt} /> by {r.reviewer}
              </>
            ) : null}
          </>
        }
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link href="/kyc">
                <ArrowLeft /> Queue
              </Link>
            </Button>
            {r.status === "pending" && (
              <>
                <Button variant="outline" onClick={() => setDialog("reject")}>
                  <X /> Reject
                </Button>
                <Button onClick={() => setDialog("approve")}>
                  <Check /> Approve
                </Button>
              </>
            )}
            {r.status === "approved" && (
              <Button variant="outline" onClick={() => setDialog("revoke")}>
                <RotateCcw /> Revoke approval
              </Button>
            )}
          </>
        }
      />

      {r.status === "rejected" && s.rejectReason && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div>
            <span className="font-medium">Rejected:</span> {s.rejectReason}
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                <span>Identity proof · {idSpec?.label ?? d.idType}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <DocumentView label="Front side" file={s.files.idFront} />
              {idSpec?.back ? <DocumentView label="Back side" file={s.files.idBack} /> : <p className="self-center text-sm text-muted-foreground">This ID type has one side.</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Proof of address · {kycLabel(KYC_ADDRESS_DOCS, d.addressDocType)}</CardTitle>
            </CardHeader>
            <CardContent>
              <DocumentView label="Document" file={s.files.addressDoc} tall />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Personal</CardTitle>
            </CardHeader>
            <CardContent>
              <Fields>
                <Field label="Full name">{d.fullName}</Field>
                <Field label="Date of birth">
                  {date(Date.parse(`${d.dateOfBirth}T00:00:00Z`))} <span className="text-muted-foreground">· age {age(d.dateOfBirth)}</span>
                </Field>
                <Field label="Gender">{kycLabel(KYC_GENDERS, d.gender)}</Field>
                <Field label="Nationality">{d.nationality}</Field>
                <Field label="Country of residence">{d.country}</Field>
              </Fields>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Contact & address</CardTitle>
            </CardHeader>
            <CardContent>
              <Fields>
                <Field label="Email">{d.email}</Field>
                <Field label="Mobile">
                  <span className="num">{d.phone}</span>
                  <div className="text-xs text-muted-foreground">Signed in with {s.account.loginPhone}</div>
                </Field>
                <Field label="Address">
                  {d.address}
                  <div>
                    {d.city}, {d.state} <span className="num">{d.postalCode}</span>
                  </div>
                </Field>
              </Fields>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Employment</CardTitle>
            </CardHeader>
            <CardContent>
              <Fields>
                <Field label="Status">{kycLabel(KYC_EMPLOYMENT_STATUSES, d.employmentStatus)}</Field>
                <Field label="Occupation">{kycLabel(KYC_OCCUPATIONS, d.occupation)}</Field>
                <Field label="Source of funds">{kycLabel(KYC_FUND_SOURCES, d.sourceOfFunds)}</Field>
                <Field label="Annual income">{kycLabel(KYC_INCOME_RANGES, d.annualIncome)}</Field>
              </Fields>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Account</CardTitle>
            </CardHeader>
            <CardContent>
              <Fields>
                <Field label="Account">
                  <span className="flex items-center gap-2">
                    <AccountLink id={r.accountId} number={s.account.number} /> <StatusBadge status={s.account.status} />
                  </span>
                </Field>
                <Field label="Signed up">
                  <DateTime ms={s.account.createdAt} />
                </Field>
                <Field label="KYC now">
                  <KycBadge status={s.account.kycStatus} />
                </Field>
              </Fields>
            </CardContent>
          </Card>
          {s.history.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Earlier submissions · {num(s.history.length)}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {s.history.map((h) => (
                  <Link key={h.id} href={`/kyc/${h.id}`} className="block rounded-lg border px-3 py-2 text-sm transition-colors hover:border-primary/40">
                    <div className="flex items-center justify-between gap-2">
                      <DateTime ms={h.submittedAt} />
                      <KycBadge status={h.status} short />
                    </div>
                    {h.rejectReason && <p className="mt-1 text-xs text-muted-foreground">{h.rejectReason}</p>}
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <ActionDialog
        open={dialog === "approve"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Approve ${d.fullName}?`}
        description="Check that the name, date of birth and photo match across the documents, and that the proof of address is recent."
        preview="The user can deposit and trade right away, and gets an “Identity verified” notification."
        confirmLabel="Approve"
        requireReason={false}
        onConfirm={() => approve({ submissionId })}
        successMessage="KYC approved"
      />
      <ActionDialog
        open={dialog === "reject"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Reject this submission?"
        description={
          <>
            The reason is shown to the user in the app, so write it for them. For example:
            <ul className="mt-1 list-disc pl-5">
              {REJECT_EXAMPLES.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </>
        }
        preview="The user is notified and can submit new documents. Deposits and new trades stay blocked."
        confirmLabel="Reject"
        destructive
        reasonLabel="Reason (shown to the user and saved in the audit log)"
        reasonPlaceholder={REJECT_EXAMPLES[0]}
        onConfirm={(reason) => reject({ submissionId, reason })}
        successMessage="KYC rejected"
      />
      <ActionDialog
        open={dialog === "revoke"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Revoke this approval?"
        description="Use this when a document turns out to be invalid after approval. The reason is shown to the user."
        preview="New deposits and trades are blocked until the user submits again and is approved. Open positions stay open and can still be closed."
        confirmLabel="Revoke approval"
        destructive
        reasonLabel="Reason (shown to the user and saved in the audit log)"
        onConfirm={(reason) => revoke({ submissionId, reason })}
        successMessage="KYC approval revoked"
      />
    </>
  );
}

function age(dob: string): number {
  const [y, m, d] = dob.split("-").map(Number) as [number, number, number];
  const now = new Date();
  let a = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) a--;
  return a;
}

function Fields({ children }: { children: ReactNode }) {
  return <dl className="space-y-3 text-sm">{children}</dl>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** An uploaded document: images inline (click for full size), PDFs embedded. */
function DocumentView({ label, file, tall }: { label: string; file: File; tall?: boolean }) {
  const height = tall ? "h-[520px]" : "h-[300px]";
  const head = (
    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <span className="font-medium text-foreground">{label}</span>
      {file?.url ? (
        <span className="flex items-center gap-2">
          {file.contentType === "application/pdf" ? "PDF" : file.contentType?.replace("image/", "").toUpperCase()} · {(file.size / 1024 / 1024).toFixed(1)} MB
          <ExternalLink href={file.url}>Open</ExternalLink>
        </span>
      ) : null}
    </div>
  );
  if (!file?.url)
    return (
      <div>
        {head}
        <div className={`flex ${height} flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm text-muted-foreground`}>
          <ImageOff className="size-5" /> {file ? "File missing from storage" : "Not uploaded"}
        </div>
      </div>
    );
  if (file.contentType === "application/pdf")
    return (
      <div>
        {head}
        <object data={file.url} type="application/pdf" className={`w-full ${height} rounded-lg border bg-muted`}>
          <div className={`flex ${height} flex-col items-center justify-center gap-2 text-sm text-muted-foreground`}>
            <FileText className="size-5" />
            <ExternalLink href={file.url}>Open the PDF</ExternalLink>
          </div>
        </object>
      </div>
    );
  return (
    <div>
      {head}
      <a href={file.url} target="_blank" rel="noreferrer noopener" className={`block ${height} overflow-hidden rounded-lg border bg-muted`} title="Open full size">
        {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL, shown as-is */}
        <img src={file.url} alt={label} className="size-full object-contain" />
      </a>
    </div>
  );
}
