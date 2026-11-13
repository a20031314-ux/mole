/**
 * 앱마다 다른 규칙을 코어에 넘기는 자리. 코어는 앱 코드를 직접 가져오지 않는다 —
 * 앱이 이 모양의 값을 만들어(예: 데이팅앱 src/lib/server/hooks.ts) 라우트 공장 함수에 넘긴다.
 *
 * 비워 두면 코어 기본 동작: 차단만 아니면 누구에게나 메시지, 차단·삭제 때 더 할 일 없음.
 */
export type CommunityHooks = {
  /** 1:1 메시지를 보낼 수 있나. 데이팅앱은 "매칭된 사람만". 기본은 늘 true(차단은 코어가 따로 막음). */
  canMessage?: (me: string, target: string) => Promise<boolean>;
  /** 차단한 직후 앱이 정리할 것(매칭 끊기 등). */
  onBlock?: (me: string, target: string) => Promise<void>;
  /** 계정을 지울 때 앱이 정리할 것(앱 전용 저장 키). 코어 키·단체방·인증·정지 기록은 코어가 지운다. */
  onAccountDelete?: (accountId: string) => Promise<void>;
  /** 차단 목록 같은 곳에 보여 줄 사람 모양. 기본은 { id, nickname }. */
  people?: (ids: string[]) => Promise<unknown[]>;
};
