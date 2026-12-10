import { after } from "next/server";
import { currentTenant, runWithTenant } from "@community/core/server/tenant.ts";
import { demoOn, runDue } from "./demoBots.ts";

/** 응답을 보낸 뒤 때가 된 가상 사용자 대본·반응을 처리(데모 가게만). next/server를 쓰니 테스트하는 demoBots.ts와 나눔. */
export function runDueLater(): void {
  const tenantId = currentTenant();
  after(() =>
    runWithTenant(tenantId, async () => {
      try {
        if (await demoOn()) await runDue(Date.now());
      } catch (error) {
        console.error("[demoBots]", error);
      }
    }),
  );
}
