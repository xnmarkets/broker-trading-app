import type { Metadata } from "next";
import Link from "next/link";
import { Phone } from "@/components/phone";
import { Button, DownloadIcon, Section } from "@/components/ui";
import { screens, site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Download",
  description: `Download the ${site.name} Android app and start practising with a virtual ${site.startingBalance}.`,
};

const installSteps = [
  { title: "Download the APK", body: "Tap the button on your Android phone. The file is about 120 MB." },
  { title: "Open the file", body: "Find it in your notifications or in the Downloads folder." },
  { title: "Allow the install", body: "If Android asks, allow installs from your browser for this file." },
  { title: "Sign in", body: "Open XN Markets and sign in with your phone number." },
];

export default function DownloadPage() {
  return (
    <>
      <div className="relative overflow-hidden border-b border-line">
        <div className="grid-bg pointer-events-none absolute inset-0" />
        <div className="iris-glow pointer-events-none absolute top-10 right-0 h-[480px] w-[560px]" />
        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-14 px-5 py-16 sm:py-24 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <h1 className="mt-6 text-4xl font-semibold tracking-tight text-balance sm:text-6xl">Get XN Markets for Android.</h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-fg-dim">
              Free to install, free to trade. Your account comes with a virtual {site.startingBalance} the moment you sign in, and a free Demo account is one switch away in Settings.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Button href={site.apkUrl} className="px-6 py-3.5 text-base">
                <DownloadIcon className="h-5 w-5" />
                Download APK
              </Button>
              {site.playStoreUrl ? (
                <Button href={site.playStoreUrl} variant="secondary" className="py-3.5">
                  Google Play
                </Button>
              ) : null}
            </div>
            <p className="mt-4 font-mono text-xs text-fg-mute">v{site.apkVersion} · Android 8.0 or newer</p>
          </div>
          <div className="mx-auto w-[250px] sm:w-[280px]">
            <Phone {...screens.home} priority />
          </div>
        </div>
      </div>

      <Section className="grid gap-14 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Installing takes about a minute</h2>
          <ol className="mt-8 space-y-px overflow-hidden rounded-[1.25rem] border border-line bg-line">
            {installSteps.map((s, i) => (
              <li key={s.title} className="flex gap-5 bg-ink p-5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent-dim font-mono text-sm text-accent">
                  {i + 1}
                </span>
                <div>
                  <p className="font-medium">{s.title}</p>
                  <p className="mt-1 text-sm text-fg-dim">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="panel h-fit p-7">
          <p className="font-medium">Before you install</p>
          <ul className="mt-5 space-y-4 text-sm leading-relaxed text-fg-dim">
            <li>Only install XN Markets from this site. An APK from anywhere else isn&apos;t ours and may have been tampered with.</li>
            <li>A newer version installs over the old one and keeps you signed in.</li>
            <li>
              XN Markets is a simulator. Balances are virtual and can&apos;t be withdrawn.{" "}
              <Link href="/legal/practice-trading" className="text-accent hover:text-fg">
                Read the notice
              </Link>
              .
            </li>
          </ul>
        </div>
      </Section>
    </>
  );
}
