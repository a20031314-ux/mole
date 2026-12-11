import type { Metadata } from "next";
import { brand } from "../../../brand.config";
import { LegalPage } from "@/components/LegalPage";
import { termsDoc } from "@/lib/legal";
import { MODULE_DEFAULTS } from "@/lib/modules";

export const metadata: Metadata = { title: "이용약관" };

/** PG 가입 심사(이용약관·환불 규정)·스토어 등록에 넣는 주소 — 기본 가게(brand.config)의 켠 모듈로 글을 고름. */
export default function Page() {
  return <LegalPage doc={termsDoc(brand.name, brand.legal, MODULE_DEFAULTS)} />;
}
