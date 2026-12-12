import { test } from "node:test";
import assert from "node:assert/strict";
import { guestLoginOn, guestNameNumbered, guestNameOf } from "./guest.ts";

test("손님 모드: 환경 변수가 이기고, 없으면 brand.config", () => {
  const before = process.env.GUEST_LOGIN;
  try {
    process.env.GUEST_LOGIN = "1";
    assert.equal(guestLoginOn(), true);
    process.env.GUEST_LOGIN = "0";
    assert.equal(guestLoginOn(), false);
    delete process.env.GUEST_LOGIN;
    assert.equal(guestLoginOn(), true, "mole은 brand.config에서 켬");
  } finally {
    if (before === undefined) delete process.env.GUEST_LOGIN;
    else process.env.GUEST_LOGIN = before;
  }
});

test("손님 이름: brand.config guestName의 {n}에 차례 번호, 없으면 손님 네 자리", () => {
  assert.equal(guestNameOf(12), "mole의 12번째 직원");
  assert.equal(guestNameNumbered(), true);
  assert.match(guestNameOf(3, ""), /^손님 \d{4}$/);
  assert.equal(guestNameOf(7, "{n}호 멤버"), "7호 멤버");
});
