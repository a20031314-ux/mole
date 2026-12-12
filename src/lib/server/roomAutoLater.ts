import { after } from "next/server";
import { currentTenant, runWithTenant } from "@community/core/server/tenant.ts";
import { runAutoSetup, runAutoSync, runDiagnose } from "./roomAuto.ts";

/** 응답을 보낸 뒤 저장소 자동 준비(데모 찾기·구조도 만들기). next/server를 쓰니 테스트하는 roomAuto.ts와 나눔. */
export function runAutoSetupLater(cardId: string, rebuild = false): void {
  later("[roomAuto]", () => runAutoSetup(cardId, { rebuild }));
}

/** 응답을 보낸 뒤 바뀐 만큼만 구조도 고치기(웹훅 push · 방을 열 때 새 커밋 확인). */
export function runAutoSyncLater(cardId: string, head = ""): void {
  later("[roomSync]", () => runAutoSync(cardId, { head }));
}

/** 응답을 보낸 뒤 저장소 진단만 다시(구상·제작 중·웹만·앱). */
export function runDiagnoseLater(cardId: string): void {
  later("[roomDiag]", () => runDiagnose(cardId));
}

function later(tag: string, job: () => Promise<unknown>): void {
  const tenantId = currentTenant();
  after(() =>
    runWithTenant(tenantId, async () => {
      try {
        await job();
      } catch (error) {
        console.error(tag, error);
      }
    }),
  );
}
