import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Landpad Control Room — Zero-XLM Onboarding for Stellar Protocol 30",
  description:
    "Self-sustaining, multi-oracle-priced, zero-XLM onboarding and programmable arrival protocol on Stellar Protocol 30 Testnet.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen antialiased selection:bg-cyan-500/30 selection:text-cyan-200">
        {children}
      </body>
    </html>
  );
}
