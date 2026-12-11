import type { Place } from "./places.ts";

/**
 * 묻는 말 → 맞는 자리(AI 없이, 크레딧 없이). 이름·경로·찾는 말이 묻는 말 안에 들어 있으면 점수.
 * 띄어쓰기·대소문자·문장부호는 무시하고, "어디야·열어 줘" 같은 꼬리는 뺀다.
 * 긴 말이 맞을수록 높게(“API 키” > “키”), 이름이 맞으면 두 배.
 */

const TAILS = ["어디야", "어디있어", "어디에있어", "어딨어", "어디예요", "어디에요", "어디", "열어줘", "열어", "보여줘", "찾아줘", "가줘", "가고싶어", "하고싶어", "하려면", "하는곳", "하는법", "는곳", "화면", "입력창", "입력칸", "창", "칸", "메뉴", "버튼", "where", "open", "how"];

export function squash(text: string): string {
  return text.toLowerCase().normalize("NFC").replace(/[\s\p{P}\p{S}]+/gu, "");
}

function core(question: string): string {
  let q = squash(question);
  for (const tail of TAILS) q = q.split(tail).join("");
  return q;
}

export type Hit = { place: Place; score: number };

export function matchPlaces(question: string, places: Place[], limit = 3): Hit[] {
  const q = core(question);
  if (q.length < 1) return [];
  const hits: Hit[] = [];
  for (const place of places) {
    let score = 0;
    const terms: [string, number][] = [[place.label, 2], ...place.path.slice(0, -1).map((t): [string, number] => [t, 0.5]), ...place.words.map((t): [string, number] => [t, 1])];
    for (const [term, weight] of terms) {
      const t = squash(term);
      if (!t) continue;
      // 한 글자 이름(“키”)은 묻는 말 전체가 그것일 때만.
      if (t.length === 1 ? q === t : q.includes(t)) score = Math.max(score, t.length * weight);
      else if (q.length >= 2 && t.includes(q)) score = Math.max(score, q.length * weight * 0.8);
    }
    if (score > 0) hits.push({ place, score });
  }
  return hits.sort((a, b) => b.score - a.score || a.place.path.length - b.place.path.length).slice(0, limit);
}

/** AI 없이 답해도 되나 — 가장 맞는 자리의 점수가 이만큼은 돼야(두 글자 이상 맞음). */
export const SURE_SCORE = 2;
