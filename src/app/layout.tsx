import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/layout/Providers";
import { DisplayModeProvider } from "@/components/layout/DisplayModeProvider";
import { ServiceWorkerRegister } from "@/components/layout/ServiceWorkerRegister";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "FINEX Trader - Indonesia Forex Platform (REAL Account)",
  description:
    "FINEX Indonesia forex trading platform with MT5 bridge, AI signals, session management and risk controls. Real account only.",
  keywords: ["FINEX", "Indonesia", "forex", "MT5", "trading", "AI signals", "XAUUSD"],
  manifest: "/manifest.json",
  applicationName: "FINEX Trader",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "FINEX Trader",
  },
  icons: {
    icon: [
      { url: "/icons/favicon.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#2563eb",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1, // trading UI: avoid accidental pinch-zoom on order buttons
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <Providers>
          <DisplayModeProvider>{children}</DisplayModeProvider>
        </Providers>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
