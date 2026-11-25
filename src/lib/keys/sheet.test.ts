import { test } from "node:test";
import assert from "node:assert/strict";
import type { KeySpec } from "@community/core/keys.ts";
import type { ModuleDef } from "@community/core/modules.ts";
import { modulesInUse, sheetRows } from "./sheet.ts";

const key = (name: string, extra: Partial<KeySpec> = {}): KeySpec => ({ name, kind: "secret", need: "feature", group: "g", purpose: "p", without: "w", ...extra });
const modules: ModuleDef[] = [{ id: "pay", label: "결제", billing: "monthly", keys: ["PAY_KEY"] }];
const keys = [
  key("BASE_KEY", { need: "core" }),
  key("PAY_KEY", { storeIn: "vault" }),
  key("OPTIONAL_KEY", { need: "optional" }),
  key("DEV_KEY", { kind: "dev" }),
  key("MAIN_URL", { alt: "ALT_URL", need: "core" }),
  key("ALT_URL", { need: "optional" }),
  key("CHECKED_KEY", { storeIn: "vault", check: "resend", example: "x" }),
];

test("필요한데 비었거나 확인에서 떨어진 키가 할 일 — 맨 위로", () => {
  const rows = sheetRows(keys, modules, { pay: true }, {
    BASE_KEY: { source: "env" },
    CHECKED_KEY: { source: "vault", savedAt: 1, check: { ok: false, at: 2, error: "UNREACHABLE" } },
    ALT_URL: { source: "env" },
  }, true);
  const todo = rows.filter((row) => row.todo).map((row) => row.name);
  assert.deepEqual(todo.sort(), ["CHECKED_KEY", "PAY_KEY"]);
  assert.ok(rows.slice(0, 2).every((row) => row.todo), "할 일이 먼저");
  assert.ok(!rows.some((row) => row.name === "DEV_KEY"), "로컬 확인 전용은 안 보임");
  assert.equal(rows.find((row) => row.name === "MAIN_URL")?.todo, false, "대신 쓰는 이름이 채워져 있으면 할 일 아님");
  assert.equal(rows.find((row) => row.name === "OPTIONAL_KEY")?.todo, false, "선택 키는 비어도 할 일 아님");
});

test("꺼진 모듈의 키는 active가 아니고 할 일도 아니다", () => {
  const rows = sheetRows(keys, modules, {}, {}, true);
  const pay = rows.find((row) => row.name === "PAY_KEY")!;
  assert.equal(pay.active, false);
  assert.equal(pay.todo, false);
  assert.deepEqual(pay.modules, ["pay"]);
});

test("키 시트에서 넣을 수 있는 것: 금고 키 + 금고 열쇠가 있을 때", () => {
  assert.equal(sheetRows(keys, modules, {}, {}, true).find((row) => row.name === "PAY_KEY")?.canEnter, true);
  assert.equal(sheetRows(keys, modules, {}, {}, false).find((row) => row.name === "PAY_KEY")?.canEnter, false);
  assert.equal(sheetRows(keys, modules, {}, {}, true).find((row) => row.name === "BASE_KEY")?.canEnter, false);
});

test("한 줄에 미리 채울 값(example)도 싣지 않는다", () => {
  const row = sheetRows(keys, modules, {}, {}, true).find((r) => r.name === "CHECKED_KEY")!;
  assert.equal("example" in row, false);
});

test("어느 가게든 켠 모듈은 켜진 것으로", () => {
  assert.deepEqual(modulesInUse({ dating: true, pay: false }, [{ pay: true }, { learn: false }]), { dating: true, pay: true });
});
