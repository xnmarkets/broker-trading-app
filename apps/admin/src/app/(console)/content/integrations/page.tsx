"use client";

import { useQuery } from "convex/react";
import { CandlestickChart, CheckCircle2, CircleAlert, CreditCard, KeyRound, Server } from "lucide-react";
import type { ReactNode } from "react";
import { CopyId } from "@/components/common/copy-id";
import { ExternalLink } from "@/components/common/external";
import { PageHeader } from "@/components/common/page-header";
import { RelativeTime } from "@/components/common/time";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/convex";

/** Read-only status of every outside service. Secrets never leave Convex: this shows set / not set. */
export default function IntegrationsPage() {
  const i = useQuery(api.admin.content.integrations);
  return (
    <>
      <PageHeader title="Integrations" description="Read-only status. Keys and secrets live in Convex environment variables and are never shown here." />
      {i === undefined ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Service
            icon={CreditCard}
            title="Razorpay"
            description="Takes payments for XN Markets Pro."
            badge={<Badge variant={i.razorpay.mode === "live" ? "success" : i.razorpay.mode === "test" ? "warning" : "muted"}>{i.razorpay.mode === "off" ? "Not configured" : `${i.razorpay.mode.toUpperCase()} mode`}</Badge>}
          >
            <Row label="Key id">{i.razorpay.keyId ? <span className="font-mono text-xs">{i.razorpay.keyId}</span> : <Missing>RAZORPAY_KEY_ID</Missing>}</Row>
            <Row label="Webhook URL">
              <CopyId value={i.razorpay.webhookUrl} short={false} />
            </Row>
            <Row label="Webhook secret">
              <Set ok={i.razorpay.webhookSecretSet} name="RAZORPAY_WEBHOOK_SECRET" />
            </Row>
            <Row label="Last webhook">{i.razorpay.lastWebhookAt ? <span className="text-xs"><span className="font-mono">{i.razorpay.lastWebhookEvent}</span> · <RelativeTime ms={i.razorpay.lastWebhookAt} /></span> : <span className="text-xs text-muted-foreground">None received yet</span>}</Row>
            <p className="pt-1 text-xs text-muted-foreground">
              In the Razorpay dashboard, subscribe the webhook to payment.captured, order.paid, payment.failed, refund.processed and refund.failed. <ExternalLink href="https://dashboard.razorpay.com/app/webhooks">Open webhooks</ExternalLink>
            </p>
          </Service>

          <Service icon={KeyRound} title="Clerk" description="Sign-in for the app (phone OTP) and for this console (email + 2FA).">
            <Row label="App issuer">
              <Set ok={i.clerk.appIssuerSet} name="CLERK_JWT_ISSUER_DOMAIN" />
            </Row>
            <Row label="App secret key">
              <Set ok={i.clerk.appSecretSet} name="CLERK_APP_SECRET_KEY" />
            </Row>
            <Row label="Admin issuer">
              <Set ok={i.clerk.adminIssuerSet} name="CLERK_ADMIN_JWT_ISSUER_DOMAIN" />
            </Row>
            <Row label="Admin secret key">
              <Set ok={i.clerk.adminSecretSet} name="CLERK_ADMIN_SECRET_KEY" />
            </Row>
            <Row label="Dashboard link">
              <Set ok={i.clerk.dashboardUrlSet} name="CLERK_APP_DASHBOARD_URL" />
            </Row>
            <p className="pt-1 text-xs text-muted-foreground">
              Reminder: SMS sign-in only reaches countries on Clerk&apos;s SMS allowlist. Check India (+91) is enabled under User &amp; authentication → Phone.
            </p>
          </Service>

          <Service icon={CandlestickChart} title="AllTick" description="Live and historical market data." badge={<Badge variant="outline">{i.alltick.provider === "alltick" ? i.alltick.plan : "Mock feed"}</Badge>}>
            <Row label="Token">
              <Set ok={i.alltick.tokenSet} name="ALLTICK_TOKEN" />
            </Row>
            <Row label="Licensed symbols">
              <span className="flex flex-wrap justify-end gap-1">
                {i.alltick.licensedSymbols.map((s) => (
                  <Badge key={s} variant="outline" className="font-mono">
                    {s}
                  </Badge>
                ))}
              </span>
            </Row>
          </Service>

          <Service icon={Server} title="Convex" description="The backend: database, functions and file storage.">
            <Row label="Deployment">
              <span className="font-mono text-xs">{i.deployment}</span>
            </Row>
            <Row label="HTTP actions URL">
              <CopyId value={i.siteUrl} short={false} />
            </Row>
          </Service>
        </div>
      )}
    </>
  );
}

function Service({ icon: Icon, title, description, badge, children }: { icon: typeof Server; title: string; description: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2 text-base">
            <Icon className="size-4 text-muted-foreground" /> {title}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {badge}
      </CardHeader>
      <CardContent>
        <dl className="divide-y">{children}</dl>
      </CardContent>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

function Set({ ok, name }: { ok: boolean; name: string }) {
  return ok ? (
    <span className="inline-flex items-center gap-1 text-xs text-success">
      <CheckCircle2 className="size-3.5" /> Set
    </span>
  ) : (
    <Missing>{name}</Missing>
  );
}

function Missing({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-destructive">
      <CircleAlert className="size-3.5" /> Not set: <span className="font-mono">{children}</span>
    </span>
  );
}
