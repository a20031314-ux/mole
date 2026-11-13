import type { Metadata, Viewport } from "next";
import "./globals.css";
import { brand } from "../../brand.config";

export const metadata: Metadata = {
  title: brand.name,
  description: brand.description,
};

export const viewport: Viewport = { themeColor: brand.themeColor, viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full bg-night text-ink">{children}</body>
    </html>
  );
}
