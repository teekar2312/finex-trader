import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/layout/Providers";
import { DisplayModeProvider } from "@/components/layout/DisplayModeProvider";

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
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <Providers>
          <DisplayModeProvider>{children}</DisplayModeProvider>
        </Providers>
      </body>
    </html>
  );
}
