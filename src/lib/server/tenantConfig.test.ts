import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveModules } from "@community/core/modules.ts";
import { brand } from "../../../brand.config.ts";
import { MODULES } from "../modules.ts";
import { publicConfigOf } from "./tenantConfig.ts";

test("모듈: 기본값 위에 가게 설정, 목록에 없는 id는 버림, 필요한 모듈이 꺼지면 같이 꺼짐", () => {
  const defs = [
    { id: "a", label: "A", billing: "monthly" as const },
    { id: "b", label: "B", billing: "monthly" as const, requires: ["a"] },
    { id: "c", label: "C", billing: "monthly" as const, requires: ["b"] },
  ];
  assert.deepEqual(resolveModules(defs, { a: true, b: true, c: true }, undefined), { a: true, b: true, c: true });
  assert.deepEqual(resolveModules(defs, { a: true, b: true, c: true }, { a: false, old: true }), { a: false, b: false, c: false });
  assert.deepEqual(resolveModules(defs, {}, { a: true, c: true }), { a: true, b: false, c: false });
});

test("가게 설정이 없으면 brand.config 그대로, 있으면 그 칸만 덮음", () => {
  const plain = publicConfigOf("main", null);
  assert.equal(plain.name, brand.name);
  assert.deepEqual(plain.headline, [...brand.headline]);
  assert.deepEqual(plain.modules, Object.fromEntries(MODULES.map((m) => [m.id, brand.features[m.id as keyof typeof brand.features] ?? false])));

  const club = publicConfigOf("run-club", {
    id: "run-club",
    brand: { name: "러닝 크루", colors: { marigold: "#22aa66" } },
    modules: { dating: false },
    settings: {},
    owners: ["secret-owner"],
    createdAt: 1,
    updatedAt: 1,
  });
  assert.equal(club.name, "러닝 크루");
  assert.equal(club.description, brand.description);
  assert.deepEqual(club.colors, { marigold: "#22aa66" });
  assert.equal(club.modules.dating, false);
  assert.equal(club.modules.meet, (brand.features as Record<string, boolean>).meet ?? false, "가게가 안 건드린 모듈은 brand.config 값");
  // 관리자 목록은 화면으로 나가지 않는다.
  assert.ok(!JSON.stringify(club).includes("secret-owner"));
});

test("웹 전용 모듈: 자금(venture)만 앱에서 숨김 — 가게 설정의 켜짐은 그대로", async () => {
  const { isWebOnly } = await import("@community/core/modules.ts");
  const { MODULES } = await import("../modules.ts");
  assert.deepEqual(MODULES.filter((m) => isWebOnly(MODULES, m.id)).map((m) => m.id), ["venture"]);
  assert.equal(isWebOnly(MODULES, "없는 모듈"), false);
});

test("아이디어 분류 칩은 기본 끔, 가게 설정으로 켬", async () => {
  const { publicConfigOf } = await import("./tenantConfig.ts");
  assert.equal(publicConfigOf("main", null).ideasCategories, false);
  const on = publicConfigOf("x", { id: "x", brand: {}, modules: {}, settings: { ideas: { categories: true } }, owners: [], createdAt: 1, updatedAt: 1 });
  assert.equal(on.ideasCategories, true);
});
