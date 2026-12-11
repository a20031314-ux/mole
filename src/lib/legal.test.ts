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
