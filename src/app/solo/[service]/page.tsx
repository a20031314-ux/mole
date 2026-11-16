import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SoloApp } from "@/components/solo/SoloApp";
import { deployedService, serviceOf } from "../../../services";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** 혼자 쓰기 서비스를 가게 서버에서 열어 보기: /solo/<서비스 id>. 서비스 하나만 내는 배포는 `/`가 그 화면(app/page.tsx). */
export default async function Page({ params }: { params: Promise<{ service: string }> }) {
  const { service: id } = await params;
  const service = serviceOf(id);
  const only = deployedService();
  if (!service || (only && only.id !== service.id)) notFound();
  return <SoloApp service={service} />;
}
