import { test } from "node:test";
import assert from "node:assert/strict";
import { can } from "./roles.ts";

test("역할별 권한", () => {
  for (const area of ["brand", "staff", "billing", "push", "book.manage", "learn"] as const) assert.ok(can("owner", area));
  assert.ok(can("manager", "push") && can("manager", "suspend") && can("manager", "book.manage"));
  assert.ok(!can("manager", "staff") && !can("manager", "billing") && !can("manager", "brand"));
  assert.ok(can("staff", "learn") && can("staff", "record") && can("staff", "book.desk") && can("staff", "members"));
  assert.ok(!can("staff", "book.manage") && !can("staff", "suspend") && !can("staff", "push") && !can("staff", "reports"));
  assert.ok(can("manager", "pay") && !can("staff", "pay"));
  assert.ok(!can(null, "members"));
});
