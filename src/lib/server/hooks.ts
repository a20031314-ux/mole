import type { CommunityHooks } from "@community/core/hooks.ts";
import { forgetDating, isMatched, pass, unmatch } from "./datingStore.ts";
import { forgetMeets } from "./meetStore.ts";
import { forgetClub } from "./clubStore.ts";
import { forgetBook } from "./bookStore.ts";
import { forgetAvailability } from "./availabilityStore.ts";
import { forgetAgent } from "./agentStore.ts";
import { forgetProfileSpace } from "./spaceStore.ts";
import { forgetPortfolio } from "./portfolioStore.ts";
import { cardsFor } from "./datingCards.ts";
import { forgetSoloSpace } from "@community/core/server/soloSpace.ts";
import { SERVICES } from "../../services.ts";

/**
 * 이 앱(데이팅)이 코어에 넘기는 규칙. 다른 업종 앱을 만들 때는 이 파일만 그 앱 규칙으로 바꾼다.
 * 쓰는 곳: app/api/dm, app/api/social, app/api/account/delete (라우트 공장 함수에 넘김).
 */
export const hooks: CommunityHooks = {
  // 매칭된 사람끼리만 1:1 메시지.
  canMessage: isMatched,
  // 차단하면 매칭·대화도 끊고, 추천에 다시 안 나오게.
  onBlock: async (me, target) => {
    await unmatch(me, target);
    await pass(me, target);
  },
  // 데이팅 프로필·사진·좋아요·매칭, 연 모임 닫기·신청 지우기, 이용권, 프로필 공간, 혼자 쓰기 개인 공간(그 뒤 코어가 단체방에서 나감).
  onAccountDelete: async (id) => {
    await forgetDating(id);
    await forgetMeets(id);
    await forgetClub(id);
    await forgetBook(id);
    await forgetAvailability(id);
    // 에이전트 채팅 키·작업 공간(가게 밖 — 한 번 지우면 끝).
    await forgetAgent(id);
    // 프로필 공간·포트폴리오.
    await forgetProfileSpace(id);
    await forgetPortfolio(id);
    // 혼자 쓰기 서비스(src/services.ts)의 개인 공간 — 가게 밖 데이터라 가게마다 불려도 한 번 지우면 끝.
    for (const service of Object.keys(SERVICES)) await forgetSoloSpace(service, id);
  },
  // 차단 목록에 사진·나이가 있는 카드로.
  people: cardsFor,
};
