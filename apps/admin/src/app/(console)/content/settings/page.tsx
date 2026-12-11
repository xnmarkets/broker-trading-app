"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "convex/react";
import { Construction, Crown, IdCard, LifeBuoy, Loader2, Smartphone, Wallet } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { ActionDialog } from "@/components/common/action-dialog";
import { VirtualTag } from "@/components/common/money";
import { PageHeader } from "@/components/common/page-header";
import { AppLimitsCard } from "@/components/users/deposit-limits-card";
import { useMe } from "@/components/shell/me";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, type FunctionReturnType } from "@/lib/convex";
import { usd } from "@/lib/format";

type Config = FunctionReturnType<typeof api.admin.content.config>;

const usdAmount = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, "A virtual USD amount like 10000");
const phone = z.string().regex(/^(\+?\d[\d\s-]{6,16})?$/, "Looks like +91 98765 43210");

// The same rules the server enforces in admin.content.saveConfig, checked as you type.
const schema = z
  .object({
    maintenanceOn: z.boolean(),
    maintenanceMessage: z.string().trim().min(5, "At least 5 characters").max(300),
    minAppVersion: z.string().regex(/^\d+\.\d+\.\d+$/, "Looks like 1.2.0"),
    demoStartingBalance: usdAmount,
    maxVirtualBalance: usdAmount,
    defaultLeverage: z.coerce.number<string | number>().int().min(1),
    leverageOptions: z.string().regex(/^\s*\d+(\s*,\s*\d+)*\s*$/, "Comma-separated whole numbers, e.g. 100, 200, 500, 2000"),
    proEnabled: z.boolean(),
    couponsEnabled: z.boolean(),
    kycRequired: z.boolean(),
    supportEmail: z.union([z.literal(""), z.email("Doesn't look like an email")]),
    supportPhone: phone,
    supportWhatsApp: phone,
  })
  .superRefine((v, ctx) => {
    if (Number(v.demoStartingBalance) > Number(v.maxVirtualBalance)) ctx.addIssue({ code: "custom", path: ["demoStartingBalance"], message: "Can't exceed the max virtual balance" });
    const opts = v.leverageOptions.split(",").map((x) => Number(x.trim()));
    if (opts.length > 12 || opts.some((x) => x < 1 || x > 2000)) ctx.addIssue({ code: "custom", path: ["leverageOptions"], message: "Up to 12 values between 1 and 2000" });
    if (!opts.includes(v.defaultLeverage)) ctx.addIssue({ code: "custom", path: ["defaultLeverage"], message: "Must be one of the leverage options" });
  });
type FormValues = z.input<typeof schema>;

const toForm = (c: Config): FormValues => ({
  maintenanceOn: c.maintenance.on,
  maintenanceMessage: c.maintenance.message,
  minAppVersion: c.minAppVersion,
  demoStartingBalance: c.demoStartingBalance,
  maxVirtualBalance: c.maxVirtualBalance,
  defaultLeverage: c.defaultLeverage,
  leverageOptions: c.leverageOptions.join(", "),
  proEnabled: c.proEnabled,
  couponsEnabled: c.couponsEnabled,
  kycRequired: c.kycRequired,
  supportEmail: c.supportEmail,
  supportPhone: c.supportPhone,
  supportWhatsApp: c.supportWhatsApp,
});

const fromForm = (v: FormValues): Config => ({
  maintenance: { on: v.maintenanceOn, message: v.maintenanceMessage.trim() },
  minAppVersion: v.minAppVersion,
  demoStartingBalance: v.demoStartingBalance,
  maxVirtualBalance: v.maxVirtualBalance,
  defaultLeverage: Number(v.defaultLeverage),
  leverageOptions: v.leverageOptions.split(",").map((x) => Number(x.trim())),
  proEnabled: v.proEnabled,
  couponsEnabled: v.couponsEnabled,
  kycRequired: v.kycRequired,
  supportEmail: v.supportEmail.trim(),
  supportPhone: v.supportPhone.trim(),
  supportWhatsApp: v.supportWhatsApp.trim(),
});

/** Human list of what will change, for the confirm dialog. */
function changes(a: Config, b: Config): string[] {
  const out: string[] = [];
  if (a.maintenance.on !== b.maintenance.on) out.push(b.maintenance.on ? "Maintenance mode turns ON: every user sees the maintenance screen right away." : "Maintenance mode turns OFF: the app opens normally.");
  else if (a.maintenance.message !== b.maintenance.message) out.push("The maintenance message changes.");
  if (a.minAppVersion !== b.minAppVersion) out.push(`Apps older than ${b.minAppVersion} show “Update required” (was ${a.minAppVersion}).`);
  if (a.demoStartingBalance !== b.demoStartingBalance) out.push(`New accounts start with ${usd(b.demoStartingBalance)} virtual (was ${usd(a.demoStartingBalance)}).`);
  if (a.maxVirtualBalance !== b.maxVirtualBalance) out.push(`Max virtual balance ${usd(a.maxVirtualBalance)} → ${usd(b.maxVirtualBalance)}.`);
  if (a.defaultLeverage !== b.defaultLeverage) out.push(`Default leverage 1:${a.defaultLeverage} → 1:${b.defaultLeverage} for new accounts.`);
  if (a.leverageOptions.join() !== [...new Set(b.leverageOptions)].sort((x, y) => x - y).join()) out.push(`Leverage options: ${b.leverageOptions.map((x) => `1:${x}`).join(", ")}.`);
  if (a.proEnabled !== b.proEnabled) out.push(b.proEnabled ? "Pro can be bought in the app again." : "Pro is hidden: nobody can buy it. Existing passes keep working.");
  if (a.couponsEnabled !== b.couponsEnabled) out.push(b.couponsEnabled ? "Coupon entry shows on the Pro screen." : "Coupon entry is hidden on the Pro screen.");
  if (a.kycRequired !== b.kycRequired) out.push(b.kycRequired ? "KYC is required again: users without approved KYC can't deposit or open trades." : "KYC is optional: everyone can deposit and trade without verification.");
  if (a.supportEmail !== b.supportEmail || a.supportPhone !== b.supportPhone || a.supportWhatsApp !== b.supportWhatsApp) out.push("Support contacts shown in the app change.");
  return out;
}

export default function SettingsPage() {
  const cfg = useQuery(api.admin.content.config);
  return (
    <>
      <PageHeader title="App settings" description="Switches and defaults the app reads live. Every save is audited with a before/after diff." />
      <div className="mb-6">
        <AppLimitsCard />
      </div>
      {cfg === undefined ? <Skeleton className="h-[640px]" /> : <SettingsForm cfg={cfg} />}
    </>
  );
}

function SettingsForm({ cfg }: { cfg: Config }) {
  const me = useMe();
  const save = useMutation(api.admin.content.saveConfig);
  const canEdit = me.can("settings.manage");
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: toForm(cfg), disabled: !canEdit });
  const [pending, setPending] = useState<Config | null>(null);
  const maintenanceOn = useWatch({ control: form.control, name: "maintenanceOn" });

  // Someone else saved: reset to the live values unless this admin is mid-edit.
  useEffect(() => {
    if (!form.formState.isDirty) form.reset(toForm(cfg));
  }, [cfg, form]);

  const diff = pending ? changes(cfg, pending) : [];
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit((v) => setPending(fromForm(v)))} className="space-y-6">
        <Section icon={Construction} title="Maintenance mode" description="Shows a maintenance screen in the app. Admins and this console are unaffected." badge={cfg.maintenance.on ? <Badge variant="danger">ON now</Badge> : null}>
          <FormField
            control={form.control}
            name="maintenanceOn"
            render={({ field }) => (
              <FormItem className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <div>
                  <FormLabel>Maintenance mode</FormLabel>
                  <FormDescription>Users can&apos;t trade or open any screen while this is on.</FormDescription>
                </div>
                <FormControl>
                  <Switch checked={field.value} onCheckedChange={field.onChange} disabled={field.disabled} />
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="maintenanceMessage"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Message</FormLabel>
                <FormControl>
                  <Textarea rows={2} maxLength={300} {...field} />
                </FormControl>
                <FormDescription>{maintenanceOn ? "Shown to users now that you're turning it on." : "Shown when maintenance is on."}</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </Section>

        <Section icon={Smartphone} title="App version" description="Apps below this version show an “Update required” screen with a store link.">
          <FormField
            control={form.control}
            name="minAppVersion"
            render={({ field }) => (
              <FormItem className="max-w-xs">
                <FormLabel>Minimum app version</FormLabel>
                <FormControl>
                  <Input className="num" placeholder="1.0.0" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </Section>

        <Section icon={Wallet} title="Demo defaults" description="Virtual money only. Changes apply to new accounts and future resets; existing balances don't change.">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="demoStartingBalance"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Starting balance (USD) <VirtualTag />
                  </FormLabel>
                  <FormControl>
                    <Input className="num" inputMode="decimal" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="maxVirtualBalance"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Max virtual balance (USD) <VirtualTag />
                  </FormLabel>
                  <FormControl>
                    <Input className="num" inputMode="decimal" {...field} />
                  </FormControl>
                  <FormDescription>No account can be credited above this.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="leverageOptions"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Leverage options</FormLabel>
                  <FormControl>
                    <Input className="num" placeholder="100, 200, 300, 400, 500, 1000, 2000" {...field} />
                  </FormControl>
                  <FormDescription>What users can pick in the app, as 1:N.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="defaultLeverage"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Default leverage</FormLabel>
                  <FormControl>
                    <Input className="num" inputMode="numeric" {...field} value={String(field.value ?? "")} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </Section>

        <Section icon={Crown} title="XN Markets Pro" description="The feature pass, paid by direct UPI and confirmed under Payments → UPI review.">
          <FormField
            control={form.control}
            name="proEnabled"
            render={({ field }) => (
              <FormItem className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <div>
                  <FormLabel>Sell Pro in the app</FormLabel>
                  <FormDescription>Off hides the buy button. Existing passes keep working until they expire.</FormDescription>
                </div>
                <FormControl>
                  <Switch checked={field.value} onCheckedChange={field.onChange} disabled={field.disabled} />
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="couponsEnabled"
            render={({ field }) => (
              <FormItem className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <div>
                  <FormLabel>Coupon entry</FormLabel>
                  <FormDescription>Shows a “Have a coupon?” field on the Pro screen.</FormDescription>
                </div>
                <FormControl>
                  <Switch checked={field.value} onCheckedChange={field.onChange} disabled={field.disabled} />
                </FormControl>
              </FormItem>
            )}
          />
        </Section>

        <Section icon={IdCard} title="Identity verification (KYC)" description="Users submit their details and an ID document from the app; you review them under Users → KYC verification.">
          <FormField
            control={form.control}
            name="kycRequired"
            render={({ field }) => (
              <FormItem className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <div>
                  <FormLabel>Require approved KYC to deposit and trade</FormLabel>
                  <FormDescription>Off lets everyone deposit and open trades without verification. Closing positions and withdrawing are never blocked.</FormDescription>
                </div>
                <FormControl>
                  <Switch checked={field.value} onCheckedChange={field.onChange} disabled={field.disabled} />
                </FormControl>
              </FormItem>
            )}
          />
        </Section>

        <Section icon={LifeBuoy} title="Support contacts" description="Shown in the app's Help screen and on the blocked-account screen. Leave a field empty to hide it.">
          <div className="grid gap-4 sm:grid-cols-3">
            {(
              [
                ["supportEmail", "Email", "support@example.com"],
                ["supportPhone", "Phone", "+91 98765 43210"],
                ["supportWhatsApp", "WhatsApp", "+91 98765 43210"],
              ] as const
            ).map(([name, label, ph]) => (
              <FormField
                key={name}
                control={form.control}
                name={name}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{label}</FormLabel>
                    <FormControl>
                      <Input placeholder={ph} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
          </div>
        </Section>

        {canEdit && (
          <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-end gap-2 border-t bg-background/90 px-4 py-3 backdrop-blur">
            {form.formState.isDirty && <span className="mr-auto text-sm text-muted-foreground">Unsaved changes</span>}
            <Button type="button" variant="ghost" disabled={!form.formState.isDirty} onClick={() => form.reset(toForm(cfg))}>
              Discard
            </Button>
            <Button type="submit" disabled={!form.formState.isDirty || form.formState.isSubmitting}>
              {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
              Review & save
            </Button>
          </div>
        )}
      </form>

      <ActionDialog
        open={pending !== null}
        onOpenChange={(o) => !o && setPending(null)}
        title="Save app settings"
        destructive={pending?.maintenance.on === true && !cfg.maintenance.on}
        confirmLabel="Save"
        disabled={diff.length === 0}
        preview={diff.length ? <ul className="list-disc space-y-1 pl-4">{diff.map((d) => <li key={d}>{d}</li>)}</ul> : "Nothing changed."}
        onConfirm={async (reason) => {
          await save({ config: pending!, reason });
          form.reset(toForm(pending!));
          toast.success("Settings saved", { description: "The app picks them up within seconds." });
        }}
      />
    </Form>
  );
}

function Section({ icon: Icon, title, description, badge, children }: { icon: typeof Wallet; title: string; description: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className="size-4 text-muted-foreground" /> {title} {badge}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}
