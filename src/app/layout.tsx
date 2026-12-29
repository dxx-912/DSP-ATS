import { Suspense, lazy } from "react";
import type { Metadata, Viewport } from "next";
import { Geist, Instrument_Serif } from "next/font/google";
import { TestBanner } from "@/components/test-banner";
import { TestRushBar } from "@/components/test-rush-bar";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
// Display serif for rushee facing headlines only.
const display = Instrument_Serif({ variable: "--font-display-serif", subsets: ["latin"], weight: "400" });

// The dev role switcher is left out of production builds entirely: the bundler
// drops this import when NODE_ENV is "production". scripts/check-client-bundle.sh verifies it.
const DevSwitcher =
  process.env.NODE_ENV === "development"
    ? lazy(() => import("@/components/dev/dev-switcher").then((m) => ({ default: m.DevSwitcher })))
    : null;

export const metadata: Metadata = {
  title: "DSP Rush",
  description: "Delta Sigma Pi rush at UCLA",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#19161e" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${display.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <Suspense>
          <TestBanner />
        </Suspense>
        <Suspense>
          <TestRushBar />
        </Suspense>
        {children}
        {DevSwitcher && (
          <Suspense>
            <DevSwitcher />
          </Suspense>
        )}
      </body>
    </html>
  );
}
