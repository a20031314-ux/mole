import type { Metadata, Viewport } from "next";
import "./globals.css";
import { brand } from "../../brand.config";

export const metadata: Metadata = {
  title: brand.name,
  description: brand.description,
  // 홈 화면에 추가하면 주소창 없이 앱처럼. 가게별 이름·아이콘·설치 설정은 화면이 가게 설정을 받고 건다(lib/tenant/client.ts).
  appleWebApp: { capable: true, statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: brand.themeColor, viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full bg-night text-ink">{children}</body>
    </html>
  );
}
