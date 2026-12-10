import { test } from "node:test";
import assert from "node:assert/strict";
import { guestLoginOn } from "./guest.ts";

test("손님 모드: 환경 변수가 이기고, 없으면 brand.config", () => {
  const before = process.env.GUEST_LOGIN;
  try {
    process.env.GUEST_LOGIN = "1";
    assert.equal(guestLoginOn(), true);
    process.env.GUEST_LOGIN = "0";
    assert.equal(guestLoginOn(), false);
    delete process.env.GUEST_LOGIN;
    assert.equal(guestLoginOn(), false, "엔진 기본 brand.config는 끔");
  } finally {
    if (before === undefined) delete process.env.GUEST_LOGIN;
    else process.env.GUEST_LOGIN = before;
  }
});
