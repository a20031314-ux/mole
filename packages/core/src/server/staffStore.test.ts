import { test } from "node:test";
import assert from "node:assert/strict";
import { leaderIds, readStaff, removeStaff, setStaff, tenantRole } from "./staffStore.ts";
import { runWithTenant } from "./tenant.ts";
import type { TenantRecord } from "./tenantStore.ts";

// KV 접속 정보 없이 메모리로(kv.ts).
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const tenant = { id: "gym-r", owners: ["acct:owner"] } as unknown as TenantRecord;

test("역할: 관리자(owners) → 직원 목록 → 없음, 가게마다 따로", async () => {
  await runWithTenant("gym-r", async () => {
    assert.equal(await tenantRole(tenant, "acct:owner"), "owner");
    assert.equal(await tenantRole(tenant, "acct:coach"), null);
    await setStaff("acct:coach", "staff", "acct:owner", 1);
    await setStaff("acct:mgr", "manager", "acct:owner", 2);
    assert.equal(await tenantRole(tenant, "acct:coach"), "staff");
    assert.equal(await tenantRole(tenant, "acct:mgr"), "manager");
    await setStaff("acct:coach", "manager", "acct:owner", 3);
    assert.equal((await readStaff()).length, 2, "같은 사람은 역할만 바뀜");
    assert.deepEqual((await leaderIds(tenant)).sort(), ["acct:coach", "acct:mgr", "acct:owner"]);
    await removeStaff("acct:mgr");
    assert.equal(await tenantRole(tenant, "acct:mgr"), null);
    assert.equal(await tenantRole(null, "acct:owner"), null);
  });
  await runWithTenant("gym-s", async () => {
    assert.equal(await tenantRole({ ...tenant, id: "gym-s" } as TenantRecord, "acct:coach"), null, "다른 가게에선 직원 아님");
  });
});
