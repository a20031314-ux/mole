import { test } from "node:test";
import assert from "node:assert/strict";
import { createPasswordAccount, deleteAccount, readAccount } from "./server/accountStore.ts";
import { createGroup, myGroups, readGroup } from "./server/groupStore.ts";

// KV 접속 정보 없이 메모리로(kv.ts).
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

async function signup(name: string) {
  const result = await createPasswordAccount(name, "password123", "anon");
  assert.ok("account" in result);
  return result.account;
}

test("계정 삭제: 앱 정리(onAccountDelete)가 단체방에서 나가기 전에 돈다", async () => {
  const made = await signup("hooktest01");
  const friend = await signup("hooktest02");
  const group = await createGroup({ owner: friend.id, name: "모임", languages: [], invite: [made.id] });

  const seen: string[] = [];
  await deleteAccount(made, async (id) => {
    // 이 시점엔 아직 단체방 기록이 남아 있어야 앱이 정리할 수 있다.
    const stillThere = await readGroup(group.id);
    seen.push(`${id}:${stillThere ? "group-alive" : "gone"}`);
  });

  assert.deepEqual(seen, [`${made.id}:group-alive`]);
  assert.equal(await readAccount(made.id), null);
  assert.deepEqual(await myGroups(made.id), []);
});

test("계정 삭제: 앱 정리 함수 없이도 된다", async () => {
  const made = await signup("hooktest03");
  await deleteAccount(made);
  assert.equal(await readAccount(made.id), null);
});
