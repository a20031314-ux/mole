"use client";

import { useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { copyText } from "@/lib/copy";
import { useWide } from "@/lib/wide";
import { ApiError } from "@community/core/api.ts";
import { AccountRequestError } from "@community/core/account/client.ts";

type Tone = "primary" | "quiet" | "danger";

const TONE: Record<Tone, string> = {
  primary: "bg-marigold text-night font-semibold hover:brightness-105",
  quiet: "border border-line text-ink hover:bg-surface",
  danger: "border border-rose/60 text-rose hover:bg-rose/10",
};

export function Button({ tone = "primary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return (
    <button
      {...props}
      className={`h-12 rounded-full px-5 text-[15px] transition disabled:opacity-40 ${TONE[tone]} ${className}`}
    />
  );
}

/**
 * 링크: 줄을 넘겨 끝까지 보이는 주소(누르면 전체 선택) + 복사 + 열기. 복사가 막힌 브라우저면 주소를 선택해 두고 "직접 복사"로 알린다.
 * children = 오른쪽에 더 붙일 버튼(새 링크·끊기 등).
 */
export function LinkBox({ url, children }: { url: string; children?: ReactNode }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const ref = useRef<HTMLParagraphElement>(null);
  const selectAll = () => {
    const range = document.createRange();
    if (!ref.current) return;
    range.selectNodeContents(ref.current);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  };
  return (
    <div className="space-y-2">
      <p ref={ref} onClick={selectAll} className="select-all break-all rounded-lg border border-line bg-surface px-3 py-2 font-mono text-[13px] leading-relaxed" aria-label="링크">
        {url}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          className="h-10"
          onClick={async () => {
            const ok = await copyText(url);
            if (!ok) selectAll();
            setState(ok ? "copied" : "manual");
            setTimeout(() => setState("idle"), 2500);
          }}
        >
          {state === "copied" ? "복사함" : "복사"}
        </Button>
        <a className="inline-flex h-10 items-center rounded-full border border-line px-4 text-[14px]" href={url} target="_blank" rel="noopener">
          열기
        </a>
        {children}
        {state === "manual" && <span className="text-[13px] text-muted">선택해 둔 주소를 Ctrl+C로 복사해 주세요</span>}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] text-muted">{label}</span>
      {children}
    </label>
  );
}

export const inputClass =
  "w-full rounded-xl border border-line bg-surface px-4 py-3 text-[15px] text-ink placeholder:text-muted/60 focus:border-marigold focus:outline-none";

/** 고를 수 있는 칩(성별·지역 등). */
export function Chip({ on, children, onClick }: { on: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full border px-3.5 py-1.5 text-[14px] transition ${
        on ? "border-marigold bg-marigold/15 text-marigold" : "border-line text-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

/** 아래에서 올라오는 시트(신고·메뉴). */
export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  // 넓은 화면(PC 웹)에서는 아래에서 올라오는 대신 오른쪽 옆 칸으로(lib/wide.ts).
  const wide = useWide();
  if (!open) return null;
  return (
    <div className={`fixed inset-0 z-50 flex bg-black/60 ${wide ? "justify-end" : "items-end justify-center"}`} onClick={onClose}>
      <div
        role="dialog"
        className={wide ? "h-dvh w-full max-w-[440px] overflow-y-auto border-l border-line bg-surface px-6 pb-8 pt-6" : "w-full max-w-md rounded-t-3xl border-t border-line bg-surface px-5 pb-8 pt-5"}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

const MESSAGES: Record<string, string> = {
  NOT_TEAM_MEMBER: "프로젝트 멤버만 할 수 있어요.",
  NOT_CREATOR: "프로젝트를 만든 사람만 할 수 있어요.",
  CASH_OFF: "현금 지급은 아직 열리지 않았어요.",
  ALREADY_SETTLED: "이미 정산한 달이에요.",
  OLD_MONTH: "지난 정산보다 앞선 달이에요.",
  NO_MOLE: "아직 mole을 가진 사람이 없어요.",
  MOLE_OFF: "mole이 꺼져 있어요.",
  BAD_MOLE_SHARE: "기여자 몫은 0~50%예요.",
  BAD_RATE: "기여마다 0~20 mole이에요.",
  BAD_UNITS: "1~100 mole이에요.",
  BAD_REVENUE: "매출을 원 단위 숫자로 적어 주세요.",
  BAD_POLICY: "설정을 확인해 주세요.",
  TRY_AGAIN: "잠시 뒤 다시 눌러 주세요.",
  NOT_TENANT_OWNER: "내가 관리하는 가게만 이을 수 있어요.",
  TENANT_LINKED: "다른 프로젝트에 이어진 가게예요.",
  BAD_TENANT: "가게를 골라 주세요.",
  CLAIM_CLOSED: "이미 정산한 기여예요.",
  CLAIM_DONE: "이미 정해진 조건이에요.",
  JOB_CLOSED: "모집이 끝난 일이에요.",
  BIDS_FULL: "지원자가 다 찼어요.",
  JOBS_FULL: "모집 중인 일이 너무 많아요.",
  BAD_RATING: "평가를 골라 주세요.",
  SELF: "나에게는 할 수 없어요.",
  NETWORK: "서버에 닿지 않아요. 연결을 확인하고 다시 눌러 주세요.",
  BAD_CLAUDE_KEY: "Claude 키 형식이 아니에요(sk-ant-api… 또는 sk-ant-oat…).",
  NEED_CLAUDE_KEY: "Claude 키를 넣어 주세요.",
  BAD_GITHUB_TOKEN: "GitHub 토큰 형식이 아니에요(ghp_… 또는 github_pat_…).",
  NEED_GITHUB_TOKEN: "이 저장소에 쓸 GitHub 토큰을 넣어 주세요.",
  NO_GITHUB_ACCESS: "이 토큰으로는 저장소에 쓸 수 없어요.",
  BAD_REPO: "저장소는 owner/name 모양으로 적어 주세요.",
  HOSTING_OFF: "지금은 mole에 저장소를 만들 수 없어요. 내 GitHub 저장소로 이어 주세요.",
  REPO_CREATE_FAILED: "저장소를 만들지 못했어요. 다시 눌러 주세요.",
  RUNNER_OFF: "이 서버에서는 작업 공간을 켤 수 없어요.",
  AGENT_KEYS_OFF: "키를 맡아 둘 열쇠(AGENT_KEYS_SECRET)가 서버에 없어요.",
  AGENT_BUSY: "에이전트가 아직 일하는 중이에요.",
  TOO_MANY_TURNS: "오늘 보낼 수 있는 만큼 보냈어요.",
  NOT_CONNECTED: "먼저 연결해 주세요.",
  NOTHING_TO_PR: "아직 올릴 변경이 없어요.",
  PR_FAILED: "PR을 만들지 못했어요.",
  TRANSFER_FAILED: "넘기지 못했어요. GitHub 아이디를 확인해 주세요.",
  BAD_LOGIN: "GitHub 아이디를 확인해 주세요.",
  SIGNED_OUT: "다시 로그인해 주세요.",
  SUSPENDED: "운영 정책으로 이용이 잠시 멈춰 있어요.",
  UNVERIFIED: "본인인증을 마치면 이용할 수 있어요.",
  TARGET_UNVERIFIED: "상대가 아직 본인인증을 하지 않았어요.",
  LIMIT: "오늘 좋아요를 모두 썼어요. 내일 다시 보낼 수 있어요.",
  BLOCKED: "차단된 상대예요.",
  NOT_MATCHED: "매칭이 끊긴 대화예요.",
  NO_PROFILE: "프로필을 먼저 만들어 주세요.",
  FULL: "사진은 6장까지 올릴 수 있어요.",
  PHOTO_INVALID: "사진을 읽지 못했어요. 다른 사진을 골라 주세요.",
  PHOTO_TOO_BIG: "사진이 너무 커요. 다른 사진을 골라 주세요.",
  BAD_BIRTH_YEAR: "만 19세 이상(연 나이)만 가입할 수 있어요.",
  WRONG_PASSWORD: "아이디나 비밀번호가 맞지 않아요.",
  USERNAME_TAKEN: "이미 쓰는 아이디예요.",
  USERNAME_INVALID: "아이디는 영문·숫자 4~20자예요.",
  PASSWORD_WEAK: "비밀번호는 8자 이상이에요.",
  TOO_MANY_TRIES: "너무 많이 시도했어요. 잠시 뒤 다시 해 주세요.",
  TOO_MANY_OPEN: "입금 기다리는 신청이 너무 많아요. 먼저 입금하거나 취소해 주세요.",
  DEPOSIT_BUSY: "지금은 충전 신청이 밀려 있어요. 잠시 뒤 다시 해 주세요.",
  DEPOSIT_OFF: "충전 신청이 꺼져 있어요.",
  BAD_PACK: "충전 상품을 다시 골라 주세요.",
  ALREADY_PAID: "이미 입금 확인한 신청이에요.",
  INVALID_EMAIL: "이메일 주소를 확인해 주세요.",
  WRONG_CODE: "코드가 맞지 않아요.",
  CODE_EXPIRED: "코드가 만료됐어요. 다시 받아 주세요.",
  RATE_LIMITED: "코드를 너무 많이 받았어요. 한 시간 뒤 다시 해 주세요.",
  SEND_FAILED: "메일을 보내지 못했어요. 잠시 뒤 다시 해 주세요.",
  GOOGLE_FAILED: "Google 로그인이 되지 않았어요.",
  GOOGLE_CANCELLED: "",
  HANDLE_INVALID: "아이디는 영문 소문자·숫자·_·. 3~20자예요.",
  HANDLE_TAKEN: "이미 쓰는 아이디예요.",
  PASSKEY_CANCELLED: "",
  PASSKEY_FAILED: "지문·얼굴 확인이 되지 않았어요. 다시 눌러 주세요.",
  PASSKEY_UNKNOWN: "이 기기의 패스키는 지워진 것이에요. 다른 방법으로 로그인해 주세요.",
  PASSKEY_UNSUPPORTED: "이 기기에서는 지문·얼굴 로그인을 쓸 수 없어요.",
  RECOVERY_WRONG: "복구 코드가 맞지 않아요.",
  OAUTH_FAILED: "로그인이 되지 않았어요. 다시 해 주세요.",
  OAUTH_EXPIRED: "시간이 지났어요. 다시 해 주세요.",
  OAUTH_CANCELLED: "",
  OAUTH_DISABLED: "이 로그인은 아직 준비되지 않았어요.",
  LINKED_ELSEWHERE: "이미 다른 계정에 연결된 로그인이에요.",
  BAD_BIRTH: "생일을 다시 골라 주세요.",
  CI_TAKEN: "이미 다른 계정에서 인증한 정보예요. 한 사람은 한 계정만 쓸 수 있어요.",
  USED: "이미 쓴 인증이에요. 다시 인증해 주세요.",
  OFF: "이 정보로는 이용할 수 없어요.",
  NOT_CONFIGURED: "본인인증이 아직 준비되지 않았어요.",
  HOST_LIMIT: "모임은 동시에 3개까지 열 수 있어요.",
  NO_SEAT: "남은 자리가 없어요.",
  CLOSED: "마감된 모임이에요.",
  REJECTED: "참가할 수 없는 모임이에요.",
  ALREADY: "이미 신청했어요.",
  NO_MEET: "없어진 모임이에요.",
  BLOCKED_TEXT: "이 내용은 올릴 수 없어요.",
  BAD_TIME: "모임 시간은 지금부터 7일 안으로 정해 주세요.",
  BAD_AREA: "동네를 적어 주세요.",
  BAD_PLACE: "장소를 적어 주세요.",
  BAD_SEATS: "인원은 나를 포함해 2~10명이에요.",
  NOT_MEMBER: "모임에 참가한 사람만 볼 수 있어요.",
  JOIN_FAILED: "참가 처리를 못 했어요. 다시 눌러 주세요.",
  // 운영자·가게 관리자 화면
  NOT_OWNER: "이 가게 관리자만 볼 수 있어요.",
  NOT_OPS: "운영자 키가 맞지 않아요.",
  OPS_DISABLED: "서버에 운영자 키(OPS_KEY)가 없어요.",
  OWNER_NOT_FOUND: "관리자로 적은 계정을 찾지 못했어요.",
  TAKEN: "이미 있는 가게 주소예요.",
  RESERVED: "쓸 수 없는 가게 주소예요.",
  BAD_ID: "가게 주소는 영문 소문자·숫자·하이픈 2~32자예요.",
  IS_OWNER: "관리자는 정지할 수 없어요.",
  NOT_FOUND: "찾지 못했어요.",
  BAD_DAYS: "기간을 다시 골라 주세요.",
  TENANT_NOT_FOUND: "없는 가게예요.",
  MODULE_OFF: "이 가게에서 쓰지 않는 기능이에요.",
  NOT_MEMBER_CLUB: "회원만 볼 수 있어요.",
  BAD_MODE: "가입 방식을 다시 골라 주세요.",
  BILLING_DISABLED: "결제가 아직 준비되지 않았어요.",
  BAD_BILLING_KEY: "카드 등록을 확인하지 못했어요. 다시 해 주세요.",
  BAD_PRICE: "요금을 다시 적어 주세요.",
  NO_NAME: "이름을 적어 주세요.",
  BAD_VALUE: "숫자가 아닌 칸이 있어요.",
  NO_ROWS: "바꾼 칸이 없어요.",
  SAME_NAME: "같은 이름이 이미 있어요.",
  TOO_MANY: "더 넣을 수 없어요.",
  TOO_MANY_UNITS: "단원이 너무 많아요.",
  TOO_MANY_CLASSES: "반이 너무 많아요.",
  HAS_PROBLEMS: "문제가 남아 있어 지울 수 없어요.",
  NO_CONCEPT: "단원과 개념을 골라 주세요.",
  NO_PROBLEM: "문제를 적어 주세요.",
  NO_TEXT: "내용을 적어 주세요.",
  NO_ANSWER: "정답을 적어 주세요.",
  BAD_LEVEL: "난이도를 다시 골라 주세요.",
  ONE_CHOICE: "보기는 두 개 이상이에요.",
  ANSWER_NOT_IN_CHOICES: "정답이 보기에 없어요.",
  BAD_GRAPH: "그래프 줄을 읽지 못했어요.",
  AI_NOT_SET: "사진 읽기가 꺼져 있어요.",
  AI_FAILED: "사진을 읽지 못했어요. 다시 찍어 주세요.",
  UNREADABLE: "문제가 보이지 않아요. 다시 찍어 주세요.",
  BAD_IMAGE: "사진을 열 수 없어요.",
  SNAP_LIMIT: "오늘은 더 찍을 수 없어요.",
  NO_TITLE: "교재 이름을 적어 주세요.",
  SOLO_LIMIT: "오늘은 더 찍을 수 없어요.",
  SOLO_BUSY: "지금은 사진 읽기가 많아요. 내일 다시 해 주세요.",
  NO_SERVICE: "없는 서비스예요.",
  INK_TOO_BIG: "필기가 너무 커요. 조금 지우고 저장해 주세요.",
  PDF_LOCKED: "잠긴 PDF는 열 수 없어요.",
  PDF_UNREADABLE: "PDF를 열 수 없어요.",
  BAD_PART: "묶음 번호를 다시 적어 주세요.",
  BAD_RESULT: "맞음·틀림을 골라 주세요.",
  BAD_STEP: "다시 눌러 주세요.",
  NO_CLASS: "반을 다시 골라 주세요.",
  TOO_BIG: "한 번에 넣기엔 너무 커요.",
  NO_MARKS: "채점한 칸이 없어요.",
  NO_STUDENTS: "이 반에 학생이 없어요.",
  NO_PROBLEMS: "문제은행에 문제가 없어요.",
  BAD_CODE: "입장 코드가 맞지 않아요.",
  HINT_LOCKED: "아직 힌트를 열 수 없어요.",
  ALREADY_DONE: "이미 푼 문제예요.",
  PRACTICE_LIMIT: "오늘 연습은 다 만들었어요.",
  ASK_LIMIT: "오늘 질문은 다 남겼어요.",
  BAD_STATUS: "처리 방법을 다시 골라 주세요.",
  NO_PASS: "쓸 수 있는 이용권이 없어요.",
  SESSION_FULL: "자리가 다 찼어요.",
  BOOK_CLOSED: "예약할 수 없는 시간이에요.",
  NO_SESSION: "없는 수업이에요.",
  NOT_BOOKED: "예약 내역이 없어요.",
  BAD_KEY: "출석 QR이 바뀌었어요. 매장의 새 QR을 찍어 주세요.",
  BOOK_BUSY: "잠시 뒤 다시 눌러 주세요.",
  HAS_BOOKINGS: "예약이 있는 수업이에요. 먼저 끄거나 예약을 취소해 주세요.",
  BAD_SLOT: "요일·시작 시각·길이·정원을 확인해 주세요.",
  BAD_PRODUCT: "이름·횟수·기간을 확인해 주세요.",
  PAY_NOT_READY: "결제 준비 중이에요.",
  NOT_OPEN: "이미 결제됐거나 취소된 청구예요.",
  BAD_KIND: "글 종류를 골라 주세요.",
  EMPTY_TEXT: "내용을 적어 주세요.",
  NEED_TAG: "사람 찾기 글에는 기술 태그를 하나 이상 적어 주세요.",
  TOO_MANY_POSTS: "오늘은 글을 더 쓸 수 없어요. 내일 다시 써 주세요.",
  OWN_POST: "내 글에는 할 수 없어요.",
  NOT_CALL: "사람 찾기 글에만 할 수 있어요.",
  ALREADY_ANSWERED: "이미 가능해요를 보냈어요.",
  BAD_NEED: "역할 정원은 1~5명이에요.",
  BAD_ROLES: "역할 자리를 1~8개 적어 주세요.",
  TOO_MANY_CARDS: "모집 중인 프로젝트에는 3개까지 들어갈 수 있어요.",
  CARD_CLOSED: "모집이 끝난 프로젝트예요.",
  SEAT_FULL: "이 자리는 다 찼어요.",
  NO_STRUCTURE: "구조도 주소를 먼저 넣어 주세요.",
  STRUCTURE_FETCH: "구조도를 가져오지 못했어요. 주소와 파일 모양을 확인해 주세요.",
  BAD_URL: "주소가 올바르지 않아요.",
  BAD_TZ: "시간대를 다시 골라 주세요.",
  BAD_WEEK: "시간표를 다시 칠해 주세요.",
  BAD_SLOT_TIME: "시각을 다시 골라 주세요.",
  NO_ATTENDEES: "참석자를 골라 주세요.",
  BOOKING_OVERLAP: "그 시각에 이미 잡힌 회의가 있어요.",
  TOO_MANY_BOOKINGS: "잡힌 회의가 너무 많아요.",
  NOT_ALLOWED: "잡은 사람만 취소할 수 있어요.",
  BAD_MERGE: "다른 대표 요청 밑으로만 묶을 수 있어요.",
  REQ_TAKEN: "이미 맡았거나 끝난 요청이에요.",
  MEET_LIVE: "이미 회의 중이에요.",
  MEET_ENDED: "끝난 회의예요.",
  MEET_MUTED: "이 회의에서는 글을 쓸 수 없어요.",
  MEET_SLOW: "조금 천천히 써 주세요.",
  CHAT_SUGGESTS: "건의는 하루 10개까지 남길 수 있어요.",
  MEET_SUGGESTS: "이 회의에서는 건의를 5개까지 남길 수 있어요.",
  ROUND_LIVE: "이미 고르는 중인 후보가 있어요.",
  ROUND_CLOSED: "마감된 후보 고르기예요.",
  ROUND_NOT_DECIDE: "아직 정할 차례가 아니에요.",
  BAD_CANDIDATE: "후보를 2~4개, 이름과 https 주소로 넣어 주세요.",
  NOT_TESTER: "프로젝트 멤버나 써보고 싶어요를 누른 사람만 고를 수 있어요.",
  OWN_CANDIDATE: "내가 만든 후보는 고를 수 없어요.",
  TRY_ALL: "모든 후보를 1분 이상 써 본 뒤 고를 수 있어요.",
  NEED_REASON: "고른 이유를 한 줄 적어 주세요.",
  BAD_COUNT: "1~100명 사이로 넣어 주세요.",
  BAD_PERSONAS: "페르소나를 한 명 이상, 이름을 넣어 주세요.",
  BAD_SCRIPT: "대본의 사람·참조(on·to)·시간 순서를 확인해 주세요.",
  IDEAS_AI_OFF: "AI 정리가 꺼져 있어요.",
  IDEAS_AI_FAILED: "AI 정리에 실패했어요. 다시 눌러 주세요.",
  CREDITS_SHORT: "크레딧이 모자라요.",
  SPACE_CHANGED: "다른 멤버가 먼저 고쳤어요. 새로 불러온 뒤 다시 고쳐 주세요.",
  GEN_LIMIT: "오늘 만들기 횟수를 다 썼어요.",
  GEN_FAILED: "만들지 못했어요. 조금 다르게 말해 주세요.",
  NO_RECIPE: "AI 키가 없어 이 요청은 못 만들어요. 블록을 직접 더해 주세요.",
  TOO_MANY_PAGES: "페이지는 12개까지예요.",
  TOO_MANY_BLOCKS: "한 페이지에 블록은 16개까지예요.",
  CODE_TOO_LONG: "코드가 너무 길어요.",
  EMPTY_CODE: "코드가 비어 있어요.",
  VOICE_FULL: "통화가 꽉 찼어요(8명).",
  BAD_HANDLE: "주소 이름은 영문 소문자·숫자·밑줄 3~20자예요.",
  CONTACT_LIMIT: "연락은 하루 3번까지예요.",
  CONTACT_OFF: "연락을 받지 않는 프로필이에요.",
  MIC_DENIED: "마이크를 쓸 수 없어요. 브라우저에서 마이크를 허용해 주세요.",
  VENTURE_CLOSED: "지금은 주문을 받지 않아요.",
  SOLD_OUT: "다 팔렸어요.",
  BAD_GOAL: "목표 금액을 확인해 주세요.",
  BAD_PEOPLE: "최소 인원을 확인해 주세요.",
  BAD_LIMIT: "개수를 확인해 주세요.",
  BAD_MONTH: "달을 확인해 주세요.",
  BAD_SHARE: "지분은 0%보다 크고 100% 이하로 적어 주세요.",
  SHARE_OVER: "지분 합이 100%를 넘어요.",
  BAD_OUTCOME: "성사 또는 취소를 골라 주세요.",
  NOT_PAID: "결제가 아직 확인되지 않았어요.",
  AMOUNT_MISMATCH: "결제 금액이 청구와 달라요. 가게에 문의해 주세요.",
  BAD_TITLE: "항목 이름을 적어 주세요.",
  BAD_AMOUNT: "금액은 100원부터 1,000만 원까지예요.",
  NO_TARGET: "받을 사람을 찾지 못했어요.",
  REFUND_FAILED: "환불하지 못했어요. 포트원 관리자 화면을 확인해 주세요.",
  PAY_KEYS_SECRET_MISSING: "서버에 PAY_KEYS_SECRET이 없어요.",
  BAD_KEYS: "상점 아이디·채널 키·비밀 키를 확인해 주세요.",
  PAY_BUSY: "잠시 뒤 다시 눌러 주세요.",
  CANCELED: "결제를 취소했어요.",
  WRONG_ATTEND_CODE: "출결 번호가 맞지 않아요.",
  ATTEND_CLOSED: "출결이 끝났어요.",
  STALE: "그새 다른 사람이 고쳤어요. 새로 불러왔어요.",
  DRAW_LOCKED: "결과가 들어간 뒤에는 바꿀 수 없어요. 편성 지우기로 다시 해 주세요.",
  TOO_FEW: "참가자가 2명 이상이어야 해요.",
  BAD_SCORE: "점수는 0부터 999까지 숫자로 적어 주세요.",
  NEED_WINNER: "동점이면 이긴 쪽을 골라 주세요.",
  NEXT_PLAYED: "다음 경기 결과가 이미 있어요. 다음 경기 결과부터 지워 주세요.",
  GROUPS_NOT_DONE: "조별 경기 결과를 모두 넣어 주세요.",
  KO_STARTED: "본선이 이미 있어요.",
  PAY_FAILED: "결제하지 못했어요. 다시 눌러 주세요.",
  BAD_FORMAT: "키 모양이 달라요. 복사할 때 빠진 글자가 없는지 봐 주세요.",
  KEY_REJECTED: "서비스가 이 키를 거절했어요. 키가 맞는지, 권한이 있는지 봐 주세요.",
  KEY_MISSING: "아직 넣은 값이 없어요.",
  KEYS_SECRET_MISSING: "키 금고 열쇠(KEYS_SECRET)가 없어요. 먼저 Vercel에 넣어 주세요.",
  ENV_ONLY: "이 키는 Vercel 환경 변수로만 넣어요.",
  UNKNOWN_KEY: "없는 키예요.",
  NAVI_AI_OFF: "AI가 꺼져 있어요.",
  NAVI_AI_FAILED: "AI가 답하지 못했어요. 다시 눌러 주세요.",
  NO_WORDS: "단어를 한 개 이상 넣어 주세요.",
  TOO_MANY_WORDS: "단어장 하나에 2,000개까지예요.",
  SAME_UNIT: "같은 이름의 단원이 있어요.",
  NO_TYPES: "문제 유형을 하나 이상 골라 주세요.",
  NO_UNITS: "단원을 골라 주세요.",
  NO_WRONG: "틀린 단어가 있는 학생이 없어요.",
};

export function errorText(error: unknown): string {
  const code =
    error instanceof ApiError || error instanceof AccountRequestError
      ? error.code
      : error instanceof Error
        ? error.message
        : "NETWORK";
  return MESSAGES[code] ?? "문제가 생겼어요. 다시 눌러 주세요.";
}

export function ErrorLine({ error }: { error: unknown }) {
  if (!error) return null;
  const text = errorText(error);
  if (!text) return null;
  return (
    <p role="alert" className="text-[14px] text-rose">
      {text}
    </p>
  );
}

// ── 아이콘(선 1.8, 24격자) ─────────────────────────────────

type IconProps = { className?: string; filled?: boolean };
const base = (className = "") => ({
  width: 24,
  height: 24,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className,
  "aria-hidden": true,
});

export const Icon = {
  heart: ({ className, filled }: IconProps) => (
    <svg {...base(className)} fill={filled ? "currentColor" : "none"}>
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />
    </svg>
  ),
  close: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  ),
  cards: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <rect x="6" y="3.5" width="12" height="17" rx="2.5" />
      <path d="M3.5 7v10M20.5 7v10" />
    </svg>
  ),
  chat: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M4 5.5h16v10H9l-5 4v-14Z" />
    </svg>
  ),
  person: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.5 20c1.4-3.6 4.2-5 7.5-5s6.1 1.4 7.5 5" />
    </svg>
  ),
  back: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  ),
  more: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <circle cx="5.5" cy="12" r="1" fill="currentColor" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1" fill="currentColor" />
    </svg>
  ),
  home: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />
    </svg>
  ),
  refresh: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </svg>
  ),
  bulb: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3Z" />
    </svg>
  ),
  growth: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M4 19h16M6 15l4-4 3 3 5-6" />
      <path d="M15 8h3v3" />
    </svg>
  ),
  search: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  ),
  plus: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  mic: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </svg>
  ),
  agree: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M7 11v9H4v-9z" />
      <path d="M7 11l4-7a2 2 0 0 1 3 2l-1 4h6a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 17.8 20H7" />
    </svg>
  ),
  lock: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  ),
  send: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M4 12 20 4l-5 16-3-7-8-1Z" />
    </svg>
  ),
  glasses: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M5 4h6l-.6 6.2A2.4 2.4 0 0 1 8 12.4a2.4 2.4 0 0 1-2.4-2.2L5 4Z" />
      <path d="M8 12.4V19M5.5 19h5" />
      <path d="M13 6h6l-.6 6.2a2.4 2.4 0 0 1-2.4 2.2 2.4 2.4 0 0 1-2.4-2.2L13 6Z" />
      <path d="M16 14.4V20M13.5 20h5" />
    </svg>
  ),
  calendar: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
      <path d="m9.5 14.6 1.8 1.8 3.4-3.4" />
    </svg>
  ),
  shield: ({ className }: IconProps) => (
    <svg {...base(className)}>
      <path d="M12 3.5 19 6v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6l7-2.5Z" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </svg>
  ),
};
