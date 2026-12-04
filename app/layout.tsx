import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PriceWatch · Costco + Target price adjustments",
  description: "Finds price drops on things you already bought at Costco and Target.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
