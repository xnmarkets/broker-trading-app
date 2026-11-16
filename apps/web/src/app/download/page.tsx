import type { Metadata } from "next";
import { Button, Card, Eyebrow, Heading, Section } from "@/components/ui";
import { PhoneMock } from "@/components/phone-mock";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Download",
  description: `Download the ${site.name} Android app (APK) and start trading forex, metals, energies and crypto from your phone.`,
};

const installSteps = [
  "Tap the download button on your Android phone to get the APK.",
  "Open the file from your notifications or your Downloads folder.",
  "If Android asks, allow installs from your browser for this one file.",
  "Tap Install, then open XN Markets and create your account.",
];

export default function DownloadPage() {
  return (
    <>
      <div className="relative overflow-hidden border-b border-line">
        <div className="absolute inset-0 glow" />
        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-16 lg:grid-cols-2">
          <div>
            <Eyebrow>Download</Eyebrow>
            <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
              Get <span className="gold-text">{site.name}</span> on your phone
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-fg-dim">
              Install the Android build directly from this page. It is the same app we ship to the
              store, signed by us, and it updates in place when you install a newer build.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button href={site.apkUrl}>Download APK &middot; v{site.apkVersion}</Button>
              {site.playStoreUrl ? (
                <Button href={site.playStoreUrl} variant="ghost">
                  Google Play
                </Button>
              ) : null}
              {site.appStoreUrl ? (
                <Button href={site.appStoreUrl} variant="ghost">
                  App Store
                </Button>
              ) : null}
            </div>
            <p className="mt-4 text-xs text-fg-mute">
              Android 8.0 or newer. iOS is available through the App Store listing when it is live.
            </p>
          </div>
          <PhoneMock className="lg:justify-self-end" />
        </div>
      </div>

      <Section>
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <Heading sub="It takes about a minute.">Installing the APK</Heading>
            <ol className="mt-8 space-y-5">
              {installSteps.map((s, i) => (
                <li key={s} className="flex gap-4">
                  <span className="font-mono text-sm text-gold">{String(i + 1).padStart(2, "0")}</span>
                  <span className="text-sm leading-relaxed text-fg-dim">{s}</span>
                </li>
              ))}
            </ol>
          </div>

          <Card>
            <h3 className="text-base font-semibold">Before you install</h3>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-fg-dim">
              <li>
                Only download {site.name} from this site or an official app store. An APK from
                anywhere else is not ours and may be tampered with.
              </li>
              <li>
                You will need to verify your identity in the app before you can fund an account and
                trade.
              </li>
              <li>
                Trading leveraged products can cost you more than you deposit. Read the risk
                disclosure before you start.
              </li>
            </ul>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button href="/legal/risk" variant="ghost">
                Risk Disclosure
              </Button>
              <Button href="/help" variant="ghost">
                Need Help?
              </Button>
            </div>
          </Card>
        </div>
      </Section>
    </>
  );
}
