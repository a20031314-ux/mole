import { test } from "node:test";
import assert from "node:assert/strict";
import { createPasswordAccount } from "@community/core/server/accountStore.ts";
import { needsDatingProfile } from "../modules.ts";
import { cardsFor, personCards } from "./datingCards.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

test("이름만 받는 가게: 데이팅·모임이 꺼져 있으면 성별·나이·사진을 묻지 않는다", () => {
  assert.equal(needsDatingProfile({ dating: false, meet: false, club: true, record: true }), false);
  assert.equal(needsDatingProfile({ dating: false, meet: true }), true);
  assert.equal(needsDatingProfile({ dating: true }), true);
});

test("동호회 회원 카드: 데이팅 프로필이 없어도 이름으로 남는다(사진 없음)", async () => {
  const signup = await createPasswordAccount("nameonly", "long-enough-password", "rc:nameonly");
  assert.ok("account" in signup);
  const id = signup.account.id;
  assert.deepEqual(await cardsFor([id]), [], "데이팅 카드는 프로필이 있어야");
  assert.deepEqual(await personCards([id, "acct:없음"]), [{ id, nickname: "nameonly", photos: [] }]);
});
