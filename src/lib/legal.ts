/**
 * 이용약관·개인정보 처리방침(/terms · /privacy) 글 — 켠 모듈에 맞춰 줄을 고른다. 순수 함수(페이지·테스트가 같이 씀).
 *
 * 왜: 스토어(Play·App Store)는 개인정보 처리방침 주소를, PG(포트원·토스페이먼츠 등) 가입 심사는 이용약관·환불 규정·
 * 사업자 정보를 본다. 앱마다 손으로 쓰지 않게 엔진이 기본 글을 만들고, 운영자 정보는 brand.config.ts legal에서.
 * 법률 검토를 대신하지 않는다 — 출시 전에 운영자가 읽고 고친다.
 */

export type LegalInfo = { operator: string; bizNo: string; contact: string; address: string };
export type LegalSection = { title: string; lines: string[] };
export type LegalDoc = { title: string; sections: LegalSection[] };

import { MOLE_TERMS } from "./ideas/mole.ts";

const on = (features: Record<string, boolean>, id: string) => features[id] === true;

/** 운영자 줄 — 빈 칸은 뺀다. */
export function operatorLines(info: LegalInfo): string[] {
  return [
    info.operator && `운영자: ${info.operator}`,
    info.bizNo && `사업자등록번호: ${info.bizNo}`,
    info.address && `주소: ${info.address}`,
    info.contact && `문의: ${info.contact}`,
  ].filter((l): l is string => Boolean(l));
}

export function privacyDoc(app: string, info: LegalInfo, features: Record<string, boolean>): LegalDoc {
  const pay = on(features, "pay");
  const iap = on(features, "iap");
  const collected = [
    "계정: 로그인 방식에 따라 아이디 또는 이메일, 닉네임·프로필 사진·소개(직접 넣은 것)",
    "이용 기록: 쓴 글·댓글·메시지, 접속 시각(서비스 제공·부정 이용 방지)",
    "알림을 켠 경우 기기 알림 주소",
    ...(pay ? ["결제(웹): 청구 항목·금액·결제 시각·결제사 거래 번호 — 카드 번호 등 결제 수단 정보는 결제사가 처리하고 앱은 받지 않음"] : []),
    ...(iap ? ["앱 안 결제: 구매한 상품·구독 기간·스토어 거래 번호(Google Play·App Store를 거쳐 RevenueCat이 처리)"] : []),
  ];
  const vendors = [
    "서버·저장: Vercel, Upstash(Redis)",
    ...(pay ? ["웹 결제: 포트원 및 연결된 결제사(예: 토스페이먼츠), 해외 결제 시 Stripe"] : []),
    ...(iap ? ["앱 안 결제: Google Play, Apple App Store, RevenueCat"] : []),
  ];
  return {
    title: `${app} 개인정보 처리방침`,
    sections: [
      { title: "모으는 정보", lines: collected },
      { title: "쓰는 곳", lines: ["로그인과 계정 유지, 글·메시지 전달, 알림, 결제 확인과 환불, 신고 처리와 부정 이용 방지"] },
      { title: "맡기는 곳", lines: vendors },
      {
        title: "보관과 삭제",
        lines: [
          "계정을 지우면(내 정보 → 계정 지우기) 그 계정의 정보와 글을 지웁니다.",
          ...(pay || iap ? ["결제 기록은 전자상거래법에 따라 5년 보관한 뒤 지웁니다."] : []),
          "신고 처리 기록은 처리를 마친 뒤 1년 안에 지웁니다.",
        ],
      },
      { title: "내 권리", lines: ["언제든 내 정보를 보고 고치고 지울 수 있고, 아래 문의로 열람·정정·삭제·처리 정지를 요청할 수 있습니다."] },
      ...(operatorLines(info).length ? [{ title: "운영자", lines: operatorLines(info) }] : []),
    ],
  };
}

export function termsDoc(app: string, info: LegalInfo, features: Record<string, boolean>): LegalDoc {
  const pay = on(features, "pay");
  const iap = on(features, "iap");
  const refund = [
    ...(pay
      ? [
          "웹 결제(청구·이용권): 결제 후 7일 안이고 쓰지 않았으면 전액 환불합니다. 일부를 쓴 이용권은 쓴 만큼을 빼고 돌려드립니다.",
          "환불은 결제한 수단으로, 요청을 받은 날부터 3영업일 안에 처리합니다.",
        ]
      : []),
    ...(iap ? ["앱 안 결제(구독·상품): Google Play·App Store의 환불 정책을 따르며 환불 요청은 각 스토어에서 합니다. 구독 해지는 스토어 구독 관리에서 하고, 남은 기간까지는 쓸 수 있습니다."] : []),
  ];
  return {
    title: `${app} 이용약관`,
    sections: [
      { title: "서비스", lines: [`${app}는 이 약관에 동의한 회원에게 서비스를 제공합니다. 약관을 바꾸면 시행 7일 전에 앱에 알립니다.`] },
      { title: "회원의 약속", lines: ["다른 사람을 사칭하거나 괴롭히는 글, 불법·음란·광고 글을 올리지 않습니다.", "어기면 글을 가리고 이용을 정지할 수 있습니다. 신고·차단은 앱 안에서 할 수 있습니다."] },
      ...(refund.length ? [{ title: "결제와 환불", lines: refund }] : []),
      // 아이디어 모듈 프로젝트의 수익 분배(lib/ideas/mole.ts) — 살 수 없고 넘길 수 없는 기여 기록.
      ...(on(features, "ideas") ? [{ title: "mole(기여 지분)", lines: [...MOLE_TERMS] }] : []),
      { title: "책임", lines: ["회원끼리 생긴 일은 당사자 사이의 일이며, 운영자는 고의나 중대한 과실이 없는 한 책임지지 않습니다."] },
      ...(operatorLines(info).length ? [{ title: "운영자", lines: operatorLines(info) }] : []),
    ],
  };
}
