/**
 * 도움말(?) 글 읽기 — public/help/<화면 id>.md를 화면에 그릴 덩어리로 바꾼다.
 * 쓰는 문법은 일부러 적게: `#` 제목 · `##`/`###` 칸 제목 · `- ` 목록 · 빈 줄로 문단 · `**굵게**`.
 * 그 밖의 문법(링크·표·그림)은 글자 그대로 보인다.
 */

export type HelpInline = { text: string; bold: boolean };
export type HelpBlock =
  | { kind: "title"; text: string }
  | { kind: "heading"; level: 2 | 3; text: string; id: string }
  | { kind: "para"; parts: HelpInline[] }
  | { kind: "list"; items: HelpInline[][] };

/** `**굵게**`만 나눈다. 짝이 안 맞으면 글자 그대로. */
export function parseInline(text: string): HelpInline[] {
  const out: HelpInline[] = [];
  const pieces = text.split("**");
  if (pieces.length % 2 === 0) return [{ text, bold: false }];
  pieces.forEach((piece, i) => piece && out.push({ text: piece, bold: i % 2 === 1 }));
  return out;
}

/** 칸 제목 → 고리 id. "할 일" → "할-일". 같은 화면 안에서 겹치지 않게 쓴다. */
export const headingId = (text: string) => text.trim().replace(/\s+/g, "-");

export function parseHelp(source: string): HelpBlock[] {
  const blocks: HelpBlock[] = [];
  let para: string[] = [];
  let list: HelpInline[][] | null = null;
  const flush = () => {
    if (para.length > 0) blocks.push({ kind: "para", parts: parseInline(para.join(" ")) });
    if (list) blocks.push({ kind: "list", items: list });
    para = [];
    list = null;
  };
  for (const raw of source.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    // HTML 주석(<!-- -->)은 글쓴이 메모 — 화면에 안 보인다(한 줄 안에서 닫히는 것만).
    if (line === "" || /^<!--.*-->$/.test(line)) {
      flush();
      continue;
    }
    const head = /^(#{1,3})\s+(.+)$/.exec(line);
    if (head) {
      flush();
      const text = head[2].trim();
      if (head[1].length === 1) blocks.push({ kind: "title", text });
      else blocks.push({ kind: "heading", level: head[1].length as 2 | 3, text, id: headingId(text) });
      continue;
    }
    const item = /^[-*]\s+(.+)$/.exec(line);
    if (item) {
      if (para.length > 0) {
        blocks.push({ kind: "para", parts: parseInline(para.join(" ")) });
        para = [];
      }
      (list ??= []).push(parseInline(item[1]));
      continue;
    }
    if (list) {
      // 목록 바로 다음 줄(빈 줄 없이)은 앞 항목에 이어 붙인다.
      const last = list[list.length - 1];
      list[list.length - 1] = parseInline(`${last.map((p) => (p.bold ? `**${p.text}**` : p.text)).join("")} ${line}`);
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}

/**
 * 지금 보는 칸(예: "할 일")에 맞는 칸 제목. 제목을 "·"로 나눠 그중 하나가 같아도 맞는다("후보 · 업데이트").
 * 없으면 null(맨 위부터).
 */
export function findSection(blocks: HelpBlock[], label: string | null | undefined): string | null {
  if (!label) return null;
  const want = label.trim();
  for (const b of blocks) {
    if (b.kind !== "heading") continue;
    if (b.text === want || b.text.split("·").some((t) => t.trim() === want)) return b.id;
  }
  return null;
}

/** 도움말 파일 주소. 화면 id는 구조도(public/structure.json)의 화면·구역 id와 같다. */
export const helpPath = (screen: string) => `/help/${screen}.md`;
