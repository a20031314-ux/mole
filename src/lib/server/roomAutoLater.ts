import { after } from "next/server";
import { currentTenant, runWithTenant } from "@community/core/server/tenant.ts";
import { runAutoSetup } from "./roomAuto.ts";

/** 응답을 보낸 뒤 저장소 자동 준비(데모 찾기·구조도 만들기). next/server를 쓰니 테스트하는 roomAuto.ts와 나눔. */
export function runAutoSetupLater(cardId: string, rebuild = false): void {
  const tenantId = currentTenant();
  after(() =>
    runWithTenant(tenantId, async () => {
      try {
        await runAutoSetup(cardId, { rebuild });
      } catch (error) {
        console.error("[roomAuto]", error);
      }
    }),
  );
}
