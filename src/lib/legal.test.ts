import { test } from "node:test";
import assert from "node:assert/strict";
import { operatorLines, privacyDoc, termsDoc } from "./legal.ts";

const EMPTY = { operator: "", bizNo: "", contact: "", address: "" };

test("운영자 줄은 채운 칸만", () => {
  assert.deepEqual(operatorLines(EMPTY), []);
  assert.deepEqual(operatorLines({ ...EMPTY, operator: "팀", contact: "a@b.c" }), ["운영자: 팀", "문의: a@b.c"]);
});

test("결제 모듈을 켜야 결제·환불 줄이 생김", () => {
  const plain = termsDoc("앱", EMPTY, {});
  assert.ok(!plain.sections.some((s) => s.title === "결제와 환불"));
  const both = termsDoc("앱", EMPTY, { pay: true, iap: true });
  const refund = both.sections.find((s) => s.title === "결제와 환불")!;
  assert.equal(refund.lines.length, 3);
  const privacy = privacyDoc("앱", { ...EMPTY, operator: "팀" }, { iap: true });
  assert.ok(privacy.sections.some((s) => s.lines.some((l) => l.includes("RevenueCat"))));
  assert.ok(!privacy.sections.some((s) => s.lines.some((l) => l.includes("포트원"))));
  assert.equal(privacy.sections.at(-1)?.title, "운영자");
});

test("아이디어 모듈을 켜면 mole(기여 지분) 약관 — 구매·양도·거래 불가", () => {
  assert.ok(!termsDoc("앱", EMPTY, {}).sections.some((s) => s.title === "mole(기여 지분)"));
  const mole = termsDoc("앱", EMPTY, { ideas: true }).sections.find((s) => s.title === "mole(기여 지분)")!;
  assert.ok(mole.lines.some((l) => l.includes("살 수 없고") && l.includes("넘기거나 팔 수 없")));
});
