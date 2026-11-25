import { test } from "node:test";
import assert from "node:assert/strict";
import type { KeySpec } from "@community/core/keys.ts";
import type { ModuleDef } from "@community/core/modules.ts";
import { serviceState, servicesFor, withRequires } from "./compose.ts";
import { MODULES } from "./modules.ts";
import { ALL_KEYS } from "./keys/registry.ts";

const mods: ModuleDef[] = [
  { id: "a", label: "A", billing: "monthly", requires: ["b"] },
  { id: "b", label: "B", billing: "monthly", requires: ["c"] },
  { id: "c", label: "C", billing: "monthly", keys: ["C_KEY"] },
  { id: "d", label: "D", billing: "monthly", keys: ["D_OPT"] },
];
const key = (name: string, extra: Partial<KeySpec>): KeySpec => ({ name, kind: "secret", need: "feature", group: "g", purpose: "", without: "", ...extra });
const keys = [
  key("BASE_URL", { kind: "linked", need: "core", service: "Store" }),
  key("C_KEY", { service: "Mail" }),
  key("D_OPT", { need: "optional", service: "Pay" }),
  key("APP_SETTING", { kind: "setting" }),
];

test("필요한 모듈은 사슬까지 같이 켠다", () => {
  assert.deepEqual(withRequires({ a: true }, mods), { a: true, b: true, c: true });
  assert.deepEqual(withRequires({ d: true, x: true }, mods), { d: true });
});

test("서비스 묶음: 공통 + 고른 모듈 것, 선택만 있는 서비스는 required false", () => {
  const none = servicesFor({}, mods, keys).map((s) => s.service);
  assert.deepEqual(none, ["Store"]);
  const all = servicesFor({ c: true, d: true }, mods, keys);
  assert.deepEqual(all.map((s) => [s.service, s.required, s.modules, s.base]), [
    ["Store", true, [], true],
    ["Mail", true, ["c"], false],
    ["Pay", false, ["d"], false],
  ]);
});

test("서비스 상태: 꼭 넣을 키가 다 있으면 준비됨(대신 쓰는 이름도 인정)", () => {
  const [store] = servicesFor({}, mods, [key("BASE_URL", { kind: "linked", need: "core", service: "Store", alt: "BASE_URL2" }), key("BASE_URL2", { need: "optional", service: "Store" })]);
  assert.equal(serviceState(store, {}).ready, false);
  assert.equal(serviceState(store, { BASE_URL2: "env" }).ready, true);
  assert.deepEqual(serviceState(store, { BASE_URL: "vault" }), { connected: 1, missing: [], ready: true });
});

test("실제 엔진: 모듈을 아무것도 안 골라도 저장소(Upstash)는 필요하고, 학습을 켜면 Anthropic이 붙는다", () => {
  const base = servicesFor({}, MODULES, ALL_KEYS).map((s) => s.service);
  assert.ok(base.includes("Upstash"));
  assert.ok(!base.includes("Anthropic"));
  const learn = servicesFor({ learn: true }, MODULES, ALL_KEYS);
  assert.deepEqual(learn.find((s) => s.service === "Anthropic")?.modules, ["learn"]);
  const pay = servicesFor({ pay: true }, MODULES, ALL_KEYS);
  assert.equal(pay.find((s) => s.service === "Stripe")?.required, false, "Stripe는 포트원 대신 쓸 때만");
  const portone = pay.find((s) => s.service === "포트원");
  assert.deepEqual([portone?.base, portone?.modules], [true, ["pay"]], "포트원: 본인인증은 기본 + 회원 결제는 pay");
});

test("모든 모듈에 한 줄 설명이 있다(조합 화면 카드)", () => {
  assert.deepEqual(MODULES.filter((m) => !m.summary).map((m) => m.id), []);
});
