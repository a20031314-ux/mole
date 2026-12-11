import { test } from "node:test";
import assert from "node:assert/strict";
import { activeEntitlements, isTestKey, oneTimePurchases, webhookAccounts, webhookAuthorized } from "./rules.ts";

const NOW = Date.parse("2026-12-11T00:00:00Z");

test("살아 있는 권한만 — 지난 것·읽을 수 없는 끝 시각은 뺌, 평생은 null", () => {
  const list = activeEntitlements(
    {
      subscriber: {
        entitlements: {
          premium: { expires_date: "2027-01-11T00:00:00Z", product_identifier: "monthly" },
          old: { expires_date: "2026-12-01T00:00:00Z", product_identifier: "monthly" },
          lifetime: { expires_date: null, product_identifier: "unlock" },
          broken: { expires_date: "언젠가", product_identifier: "x" },
        },
      },
    },
    NOW,
  );
  assert.deepEqual(list.map((e) => e.id), ["lifetime", "premium"]);
  assert.equal(list[0].expiresAt, null);
  assert.equal(activeEntitlements({}).length, 0);
});

test("한 번 산 것 — 거래 id 없는 줄은 뺌, 테스트 스토어 표시", () => {
  const list = oneTimePurchases({
    subscriber: {
      non_subscriptions: {
        credits_100: [
          { id: "t2", purchase_date: "2026-12-10T00:00:00Z", store: "test_store" },
          { id: "t1", purchase_date: "2026-12-09T00:00:00Z", store: "play_store" },
          { purchase_date: "2026-12-08T00:00:00Z" },
        ],
      },
    },
  });
  assert.deepEqual(list.map((p) => p.transactionId), ["t1", "t2"]);
  assert.equal(list[1].sandbox, true);
  assert.equal(list[0].sandbox, false);
});

test("테스트 키·웹훅 확인", () => {
  assert.equal(isTestKey("test_abc"), true);
  assert.equal(isTestKey("goog_abc"), false);
  assert.equal(webhookAuthorized("Bearer s3cret", "s3cret"), true);
  assert.equal(webhookAuthorized("s3cret", "Bearer s3cret"), true);
  assert.equal(webhookAuthorized("s3cre", "s3cret"), false);
  assert.equal(webhookAuthorized("s3cretX", "s3cret"), false);
  assert.equal(webhookAuthorized(null, "s3cret"), false);
  assert.equal(webhookAuthorized("x", undefined), false);
});

test("웹훅 계정 — 익명 id는 뺌", () => {
  assert.deepEqual(
    webhookAccounts({ event: { type: "TRANSFER", app_user_id: "lb_a", transferred_from: ["$RCAnonymousID:1", "lb_b"], transferred_to: ["lb_c"] } }).sort(),
    ["lb_a", "lb_b", "lb_c"],
  );
  assert.deepEqual(webhookAccounts(null), []);
});
