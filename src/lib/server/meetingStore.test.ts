import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { closeMeeting, hideMeetingMessage, linkRequest, listMeetingRecords, muteInMeeting, openMeeting, readMeeting, saveMeetingSummary, sayInMeeting } from "./meetingStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const NOW = Date.UTC(2026, 11, 11, 3);

test("회의: 열기(하나만) → 글 → 숨기기·막기·요청 잇기 → 끝내기·기록 → 요약 고치기 → 다시 열기", async () => {
  await runWithTenant("meet-a", async () => {
    const card = "c1";
    assert.ok((await openMeeting(card, "h", { title: "요청 정리", streamUrl: "https://youtu.be/abcDEF12345" }, NOW)).ok);
    assert.deepEqual(await openMeeting(card, "h", { title: "또", streamUrl: "" }, NOW), { ok: false, error: "MEET_LIVE" });

    const a = await sayInMeeting(card, "u1", { text: "버튼이 작아요", kind: "suggest" }, false, NOW);
    assert.ok(a.ok);
    const b = await sayInMeeting(card, "u2", { text: "광고", kind: "chat" }, false, NOW);
    assert.ok(b.ok);
    await hideMeetingMessage(card, a.value.id, true);
    await hideMeetingMessage(card, a.value.id, false);
    await muteInMeeting(card, "u2", true);
    assert.deepEqual(await sayInMeeting(card, "u2", { text: "또 광고", kind: "chat" }, false, NOW + 10_000), { ok: false, error: "MEET_MUTED" });
    await linkRequest(card, "r1", [a.value.id]);

    let m = await readMeeting(card);
    assert.equal(m?.messages.find((x) => x.id === b.value.id)?.hidden, true, "막으면 그 사람 글도 숨김");
    assert.equal(m?.messages.find((x) => x.id === a.value.id)?.requestId, "r1");
    assert.deepEqual(m?.requests, ["r1"]);

    assert.ok((await closeMeeting(card, "  - 결정: 버튼 키움 ", NOW + 60_000)).ok);
    m = await readMeeting(card);
    assert.equal(m?.endedAt, NOW + 60_000);
    assert.deepEqual(await sayInMeeting(card, "u1", { text: "끝?", kind: "chat" }, false, NOW + 70_000), { ok: false, error: "MEET_ENDED" });
    let records = await listMeetingRecords(card);
    assert.deepEqual(records.map((r) => [r.title, r.summary, r.requests, r.messages]), [["요청 정리", "- 결정: 버튼 키움", 1, 1]]);

    assert.ok((await saveMeetingSummary(card, records[0].id, "- 결정: 버튼 키움\n- 남은 일: 없음")).ok);
    assert.equal((await readMeeting(card))?.summary, "- 결정: 버튼 키움\n- 남은 일: 없음");

    assert.ok((await openMeeting(card, "h", { title: "둘째", streamUrl: "" }, NOW + 100_000)).ok);
    await closeMeeting(card, "", NOW + 200_000);
    records = await listMeetingRecords(card);
    assert.deepEqual(records.map((r) => r.title), ["둘째", "요청 정리"]);
  });
});
