import { test } from "node:test";
import assert from "node:assert/strict";
import type { KeySpec } from "../keys.ts";
import { checkKey, checkRecord } from "./keyCheck.ts";

const spec = (extra: Partial<KeySpec> = {}): KeySpec => ({
  name: "RESEND_API_KEY", kind: "secret", need: "feature", group: "로그인", purpose: "", without: "", pattern: "^re_", check: "resend", ...extra,
});

const fakeFetch = (status: number, seen: { url?: string; headers?: HeadersInit } = {}) =>
  (async (url: string | URL | Request, init?: RequestInit) => {
    seen.url = String(url);
    seen.headers = init?.headers;
    return new Response("{}", { status });
  }) as typeof fetch;

test("형식이 틀리면 부르지 않고 BAD_FORMAT", async () => {
  let called = false;
  const fetcher = (async () => {
    called = true;
    return new Response("{}");
  }) as typeof fetch;
  assert.deepEqual(await checkKey(spec(), "sk-wrong", fetcher), { ok: false, error: "BAD_FORMAT" });
  assert.deepEqual(await checkKey(spec(), "   ", fetcher), { ok: false, error: "BAD_FORMAT" });
  assert.equal(called, false);
});

test("200이면 통과, 키는 헤더로만 보낸다", async () => {
  const seen: { url?: string; headers?: HeadersInit } = {};
  assert.deepEqual(await checkKey(spec(), "re_abc", fakeFetch(200, seen)), { ok: true, checked: true });
  assert.equal(seen.url, "https://api.resend.com/domains");
  assert.ok(!seen.url?.includes("re_abc"), "주소에 키를 싣지 않음");
});

test("401·403이면 REJECTED, 그 밖이나 연결 실패는 UNREACHABLE", async () => {
  assert.deepEqual(await checkKey(spec(), "re_abc", fakeFetch(401)), { ok: false, error: "REJECTED" });
  assert.deepEqual(await checkKey(spec(), "re_abc", fakeFetch(403)), { ok: false, error: "REJECTED" });
  assert.deepEqual(await checkKey(spec(), "re_abc", fakeFetch(500)), { ok: false, error: "UNREACHABLE" });
  const broken = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  assert.deepEqual(await checkKey(spec(), "re_abc", broken), { ok: false, error: "UNREACHABLE" });
});

test("확인 방법이 없으면 형식만 보고 통과(checked: false)", async () => {
  assert.deepEqual(await checkKey(spec({ check: undefined, pattern: undefined }), "anything", fakeFetch(500)), { ok: true, checked: false });
});

test("남길 확인 결과: 실제로 확인했을 때만", () => {
  assert.deepEqual(checkRecord({ ok: true, checked: true }, 5), { ok: true, at: 5 });
  assert.equal(checkRecord({ ok: true, checked: false }, 5), undefined);
  assert.deepEqual(checkRecord({ ok: false, error: "UNREACHABLE" }, 5), { ok: false, at: 5, error: "UNREACHABLE" });
});
