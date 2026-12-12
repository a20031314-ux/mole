import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanDesign, countNodes, designToJsx, findNode, insertNode, moveNode, newNode, removeNode, starterDesign, wrapInFrame } from "./design.ts";
import { cleanSpace } from "./space.ts";

let n = 0;
const rand = () => `r${(n++).toString(36)}`;

test("토큰 밖 값은 기본값으로, 맨 위는 틀이어야", () => {
  const cleaned = cleanDesign({ type: "frame", gap: 13, fill: "#ff0000", children: [{ type: "text", text: "สวัสดี", size: 99, color: "rose" }] }, rand);
  assert.ok(cleaned.ok);
  assert.equal(cleaned.value.gap, 12);
  assert.equal(cleaned.value.fill, "surface");
  const text = cleaned.value.children![0];
  assert.equal(text.size, 15);
  assert.equal(text.color, "ink");
  assert.equal(text.text, "สวัสดี");
  assert.deepEqual(cleanDesign({ type: "text" }, rand), { ok: false, error: "BAD_DESIGN" });
});

test("그림은 data URL만, 크기·개수 한도", () => {
  assert.deepEqual(cleanDesign({ type: "frame", children: [{ type: "image", src: "https://evil.example/x.png" }] }, rand), { ok: false, error: "BAD_IMAGE" });
  const ok = cleanDesign({ type: "frame", children: [{ type: "image", src: "data:image/png;base64,AAAA", h: 9999 }] }, rand);
  assert.ok(ok.ok);
  assert.equal(ok.value.children![0].h, 600);
});

test("깊이·개수가 넘으면 거절", () => {
  let deep: Record<string, unknown> = { type: "frame", children: [] };
  for (let i = 0; i < 10; i++) deep = { type: "frame", children: [deep] };
  assert.deepEqual(cleanDesign(deep, rand), { ok: false, error: "DESIGN_TOO_DEEP" });
  const wide = { type: "frame", children: Array.from({ length: 250 }, () => ({ type: "divider" })) };
  assert.deepEqual(cleanDesign(wide, rand), { ok: false, error: "DESIGN_TOO_BIG" });
});

test("편집: 넣기·옮기기·감싸기·빼기", () => {
  let root = starterDesign(rand);
  const [title, button] = root.children!;
  const input = newNode("input", "in1");
  root = insertNode(root, title.id, input); // 글 뒤에
  assert.deepEqual(
    root.children!.map((c) => c.id),
    [title.id, "in1", button.id],
  );
  root = moveNode(root, "in1", 1);
  assert.deepEqual(
    root.children!.map((c) => c.id),
    [title.id, button.id, "in1"],
  );
  root = wrapInFrame(root, button.id, "row1");
  assert.equal(findNode(root, "row1")?.children?.[0].id, button.id);
  root = insertNode(root, "row1", newNode("button", "b2")); // 틀 안 끝에
  assert.equal(findNode(root, "row1")?.children?.length, 2);
  root = removeNode(root, "row1");
  assert.equal(countNodes(root), 3);
});

test("그린 것은 앱 토큰 JSX로 1:1", () => {
  const root = { ...newNode("frame", "f"), dir: "row" as const, gap: 8 as const, pad: 16 as const, children: [{ ...newNode("text", "t"), text: "¡Hola {x}!" }, newNode("button", "b")] };
  const jsx = designToJsx(root);
  assert.match(jsx, /flex flex-row gap-2 p-4/);
  assert.match(jsx, /bg-surface border border-line rounded-2xl/);
  assert.match(jsx, /text-\[17px\] text-ink font-semibold/);
  assert.match(jsx, /\{"\{"\}x\{"\}"\}/);
  assert.match(jsx, /<Button tone="primary"/);
});

test("캔버스 블록은 공간에 저장되고, 디자인이 없으면 처음 틀", () => {
  const made = cleanSpace({ pages: [{ id: "a", title: "화면", blocks: [{ kind: "design", title: "첫 화면" }] }] }, 1, rand);
  assert.ok(made.ok);
  assert.equal(made.value.pages[0].blocks[0].design?.type, "frame");
  const bad = cleanSpace({ pages: [{ id: "a", title: "화면", blocks: [{ kind: "design", design: { type: "text" } }] }] }, 1, rand);
  assert.deepEqual(bad, { ok: false, error: "BAD_DESIGN" });
});
