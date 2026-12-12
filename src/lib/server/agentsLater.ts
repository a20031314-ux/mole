import { after } from "next/server";
import { currentTenant, runWithTenant } from "@community/core/server/tenant.ts";
import { runDue } from "./agents.ts";

/** 응답을 보낸 뒤 때가 된 가상 사용자 대본·반응을 처리(모듈 켬 + 데모 가게만). next/server를 쓰니 테스트하는 agents.ts와 나눔. */
export function runAgentsLater(): void {
  const tenantId = currentTenant();
  after(() =>
    runWithTenant(tenantId, async () => {
      try {
        await runDue(Date.now());
      } catch (error) {
        console.error("[agents]", error);
      }
    }),
  );
}
