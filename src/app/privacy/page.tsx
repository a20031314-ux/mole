import type { Metadata } from "next";
import { brand } from "../../../brand.config";
import { LegalPage } from "@/components/LegalPage";
import { privacyDoc } from "@/lib/legal";
import { MODULE_DEFAULTS } from "@/lib/modules";

export const metadata: Metadata = { title: "개인정보 처리방침" };

/** 스토어 등록·PG 심사에 넣는 주소 — 기본 가게(brand.config)의 켠 모듈로 글을 고름. */
export default function Page() {
  return <LegalPage doc={privacyDoc(brand.name, brand.legal, MODULE_DEFAULTS)} />;
}
