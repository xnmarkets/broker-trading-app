import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { APP_ENV } from "@/lib/env";
import { Providers } from "./providers";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

const envTag = APP_ENV === "prod" ? "PROD" : "DEV";

export const metadata: Metadata = {
  title: { default: `XN Markets Admin · ${envTag}`, template: `%s · XN Markets Admin · ${envTag}` },
  description: "XN Markets - all in one trading app. Admin console for users, payments, markets, messages and settings.",
  robots: { index: false, follow: false },
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#06080B" },
    { media: "(prefers-color-scheme: light)", color: "#F6F7FA" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN" className={`dark ${inter.variable} ${mono.variable}`} suppressHydrationWarning>
      <body className="min-h-svh font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
