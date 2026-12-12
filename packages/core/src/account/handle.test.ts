import assert from "node:assert/strict";
import test from "node:test";
import { isReservedHandle, normalizeHandle, randomHandle } from "./shared.ts";

test("무작위 아이디는 늘 쓸 수 있는 모양", () => {
  for (let i = 0; i < 200; i++) {
    const handle = randomHandle();
    assert.equal(normalizeHandle(handle), handle);
    assert.equal(isReservedHandle(handle), false);
    assert.match(handle, /^user_[a-z0-9]{6}$/);
  }
  assert.equal(randomHandle(() => 0), "user_aaaaaa");
});
