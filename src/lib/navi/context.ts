/**
 * 이동식 에이전트 비서가 아는 "지금 화면" — 화면이 열려 있는 동안 자기를 알린다(시리가 지금 앱을 아는 것처럼).
 * 화면(예: 프로젝트 방)이 `useNaviSubject`로 { 종류 · id · 이름 · 지금 칸 · 열 수 있는 칸 · 여는 함수 }를 올리고, 닫히면 내린다.
 * 여러 겹이면 마지막에 올린 것(가장 위 화면)이 "여기". 비서의 동작(actions.ts)은 이것을 대상으로 삼는다 — "여기 보이스룸 추가해줘".
 * 화면 상태는 이 탭 안에만 있고 서버로는 종류·id·칸 이름만 간다(AI에게 문맥으로).
 */
import { useEffect, useRef, useState } from "react";

export type NaviTarget = { id: string; label: string };

export type NaviSubject = {
  /** 무엇을 보고 있나 — 모듈이 정하는 이름(예: "room"). */
  kind: string;
  id: string;
  /** 사람이 읽는 이름(답에 "‘mole’ 방에서"처럼). */
  label: string;
  /** 지금 칸 id. */
  section?: string | null;
  /** 이 화면에서 비서가 열어 줄 수 있는 칸. */
  targets?: NaviTarget[];
  /** 칸 열기(targets의 id). */
  open?: (target: string) => void;
};

const stack: { key: symbol; subject: NaviSubject }[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());

export function pushSubject(key: symbol, subject: NaviSubject) {
  const at = stack.findIndex((s) => s.key === key);
  if (at >= 0) stack[at] = { key, subject };
  else stack.push({ key, subject });
  changed();
}

export function dropSubject(key: symbol) {
  const at = stack.findIndex((s) => s.key === key);
  if (at < 0) return;
  stack.splice(at, 1);
  changed();
}

/** 지금 "여기"(가장 위 화면). 없으면 null. */
export function currentSubject(): NaviSubject | null {
  return stack.at(-1)?.subject ?? null;
}

export function onSubjectChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 화면이 열려 있는 동안 자기를 비서에게 알린다. subject가 null이면 내린다. 함수(open)는 늘 최신 것을 부른다. */
export function useNaviSubject(subject: NaviSubject | null) {
  const [key] = useState(() => Symbol("navi-subject"));
  const openRef = useRef(subject?.open);
  useEffect(() => {
    openRef.current = subject?.open;
  });
  const sig = subject ? JSON.stringify([subject.kind, subject.id, subject.label, subject.section ?? null, subject.targets ?? []]) : "";
  useEffect(() => {
    if (!sig) return dropSubject(key);
    const [kind, id, label, section, targets] = JSON.parse(sig) as [string, string, string, string | null, NaviTarget[]];
    pushSubject(key, { kind, id, label, section, targets, open: (t) => openRef.current?.(t) });
  }, [key, sig]);
  useEffect(() => () => dropSubject(key), [key]);
}
