"use client";

import { useEffect, useState } from "react";
import { learnApi, parentPageUrl, studentPageUrl, type Share } from "@/lib/learn/client";
import { DEFAULT_REVEAL, type RevealSettings } from "@/lib/learn/solve";
import { Button, Chip } from "../ui";
import { Section } from "./parts";

/**
 * 학습 탭 "풀이": 학생 화면 주소, 힌트·해설 공개 설정. 학생 화면의 학부모 링크·시험지의 힌트 허용도 여기 부품.
 */
type Run = (work: () => Promise<unknown>, after?: () => Promise<void>) => Promise<void>;

async function copy(text: string, done: () => void) {
  try {
    await navigator.clipboard.writeText(text);
    done();
  } catch {
    window.prompt("", text);
  }
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button tone="quiet" className="h-10" onClick={() => copy(text, () => setCopied(true))}>
      {copied ? "복사됨" : label}
    </Button>
  );
}

function Choice<T extends string | number | boolean>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-[14px] text-muted">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Chip key={String(o.id)} on={value === o.id} onClick={() => onChange(o.id)}>
            {o.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}

export function PlaySettings({ busy, run }: { busy: boolean; run: Run }) {
  const [settings, setSettings] = useState<RevealSettings | null>(null);
  const [saved, setSaved] = useState<RevealSettings | null>(null);

  useEffect(() => {
    learnApi.reveal().then(
      (r) => {
        setSettings(r.settings);
        setSaved(r.settings);
      },
      () => setSettings(DEFAULT_REVEAL),
    );
  }, []);

  if (!settings) return <p className="text-muted">…</p>;
  const url = studentPageUrl();
  const set = (patch: Partial<RevealSettings>) => setSettings({ ...settings, ...patch });
  const changed = JSON.stringify(settings) !== JSON.stringify(saved);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="학생 화면">
        <code className="block break-all rounded-xl bg-surface p-3 text-[14px]">{url}</code>
        <div className="flex gap-2">
          <CopyButton text={url} label="주소 복사" />
          <a className="inline-flex h-10 items-center rounded-full border border-line px-4 text-[14px]" href={url} target="_blank" rel="noopener">
            열기
          </a>
        </div>
      </Section>
      <Section title="힌트·해설">
        <Choice
          label="힌트"
          value={settings.hints}
          options={[
            { id: "now", label: "바로" },
            { id: "tried", label: "한 번 틀린 뒤" },
            { id: "teacher", label: "강사 허용" },
          ]}
          onChange={(hints) => set({ hints })}
        />
        <Choice
          label="답 기회"
          value={settings.tries}
          options={[
            { id: 1, label: "1번" },
            { id: 2, label: "2번" },
          ]}
          onChange={(tries) => set({ tries })}
        />
        <Choice
          label="해설"
          value={settings.steps}
          options={[
            { id: "after", label: "다 푼 뒤 단계별" },
            { id: "off", label: "안 보임" },
          ]}
          onChange={(steps) => set({ steps })}
        />
        <Choice
          label="해설 숫자"
          value={settings.mask}
          options={[
            { id: true, label: "가리기" },
            { id: false, label: "보이기" },
          ]}
          onChange={(mask) => set({ mask })}
        />
        <Button
          disabled={busy || !changed}
          onClick={() =>
            run(async () => {
              const r = await learnApi.saveReveal(settings);
              setSettings(r.settings);
              setSaved(r.settings);
            })
          }
        >
          저장
        </Button>
      </Section>
    </div>
  );
}

/** 학생 화면: 학부모 리포트 링크 만들기·복사·끊기. */
export function ParentLink({ student, busy, run }: { student: string; busy: boolean; run: Run }) {
  const [share, setShare] = useState<Share | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    learnApi.share(student).then(
      (r) => alive && setShare(r.share),
      () => alive && setShare(null),
    );
    return () => {
      alive = false;
    };
  }, [student]);

  if (share === undefined) return <p className="text-muted">…</p>;
  if (!share)
    return (
      <Button tone="quiet" className="h-10" disabled={busy} onClick={() => run(async () => setShare((await learnApi.makeShare(student)).share))}>
        링크 만들기
      </Button>
    );
  const url = parentPageUrl(share.key);
  return (
    <div className="space-y-2">
      <code className="block break-all rounded-xl bg-surface p-3 text-[13px]">{url}</code>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={url} label="링크 복사" />
        <a className="inline-flex h-10 items-center rounded-full border border-line px-4 text-[14px]" href={url} target="_blank" rel="noopener">
          열기
        </a>
        <Button tone="quiet" className="h-10" disabled={busy} onClick={() => run(async () => setShare((await learnApi.makeShare(student)).share))}>
          새 링크
        </Button>
        <Button tone="quiet" className="h-10" disabled={busy} onClick={() => run(async () => setShare((await learnApi.removeShare(student)).share))}>
          끊기
        </Button>
      </div>
    </div>
  );
}

/** 시험지 화면: 공개 설정이 "강사 허용"일 때만 힌트 허용 칩. */
export function SheetHints({ id, open, busy, run }: { id: string; open: boolean; busy: boolean; run: Run }) {
  const [rule, setRule] = useState<RevealSettings["hints"] | null>(null);
  const [on, setOn] = useState(open);
  useEffect(() => {
    let alive = true;
    learnApi.reveal().then(
      (r) => alive && setRule(r.settings.hints),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  if (rule !== "teacher") return null;
  return (
    <Chip
      on={on}
      onClick={() => {
        if (!busy) run(async () => setOn((await learnApi.sheetHints(id, !on)).sheet.hintsOpen === true));
      }}
    >
      힌트 허용
    </Chip>
  );
}
