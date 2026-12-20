import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Landpad — Receive USDC in an Empty Stellar Wallet in 1 Click",
  description:
    "Receive USDC in a brand-new, empty Stellar wallet with zero XLM required. Turn on your wallet, enable USDC, and claim your money in 1 click.",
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
