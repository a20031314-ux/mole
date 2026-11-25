"use client";

import { useEffect, useState } from "react";
import type { KeyRow } from "@/lib/keys/sheet";
import { copyText } from "@/lib/copy";
import { Button, ErrorLine, inputClass } from "../ui";
import { Section } from "./parts";

/**
 * 키 시트(/ops "키") — 켠 모듈에 필요한 키를 한 화면에서. 넣어야 할 것이 맨 위.
 * 값은 서버가 돌려주지 않는다(어디서 왔나·확인 결과만). 넣은 값은 이 화면 → 서버 금고로만 간다.
 */
type Call = <T>(body: Record<string, unknown>) => Promise<T>;
type Sheet = { keys: KeyRow[]; vaultReady: boolean };

const STATUS: Record<string, { label: string; tone: string }> = {
  todo: { label: "입력 필요", tone: "border-rose/50 bg-rose/10 text-rose" },
  failed: { label: "확인 실패", tone: "border-rose/50 bg-rose/10 text-rose" },
  env: { label: "연결됨", tone: "border-line text-ink" },
  vault: { label: "연결됨", tone: "border-line text-ink" },
  empty: { label: "비어 있음", tone: "border-line text-muted" },
};

function statusOf(row: KeyRow): keyof typeof STATUS {
  if (row.lastCheck?.ok === false && row.source !== "missing") return "failed";
  if (row.todo) return "todo";
  return row.source === "missing" ? "empty" : row.source;
}

function randomSecret(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return btoa(String.fromCharCode(...buf)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function KeySheet({ call }: { call: Call }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let alive = true;
    call<Sheet>({ action: "keys" }).then(
      (r) => alive && setSheet(r),
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [call]);

  async function act(body: Record<string, unknown>): Promise<boolean> {
    setError(null);
    try {
      setSheet(await call<Sheet>(body));
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    }
  }

  if (!sheet) {
    return (
      <Section title="키">
        <ErrorLine error={error} />
        {!error && <p className="text-muted">…</p>}
      </Section>
    );
  }

  const visible = sheet.keys.filter((row) => all || row.active);
  const todo = visible.filter((row) => statusOf(row) === "todo" || statusOf(row) === "failed");
  const done = visible.filter((row) => row.source !== "missing" && statusOf(row) !== "failed");
  const empty = visible.filter((row) => row.source === "missing" && !row.todo);
  const hidden = sheet.keys.length - sheet.keys.filter((row) => row.active).length;

  return (
    <Section title="키">
      <p className="text-[13px] text-muted">
        입력 필요 {todo.length} · 연결됨 {done.length}
        {!sheet.vaultReady && " · 금고 닫힘(KEYS_SECRET)"}
      </p>
      <ErrorLine error={error} />
      <KeyGroup rows={todo} sheet={sheet} act={act} />
      {done.length > 0 && <KeyGroup title="연결됨" rows={done} sheet={sheet} act={act} />}
      {empty.length > 0 && <KeyGroup title="선택" rows={empty} sheet={sheet} act={act} folded />}
      {hidden > 0 && (
        <button className="text-[13px] text-muted underline" onClick={() => setAll(!all)}>
          {all ? "켠 모듈 키만" : `꺼진 모듈 키 ${hidden}개`}
        </button>
      )}
    </Section>
  );
}

function KeyGroup({ title, rows, sheet, act, folded = false }: { title?: string; rows: KeyRow[]; sheet: Sheet; act: (body: Record<string, unknown>) => Promise<boolean>; folded?: boolean }) {
  const [open, setOpen] = useState(!folded);
  if (!rows.length) return null;
  return (
    <div className="space-y-2">
      {title && (
        <button className="flex w-full items-center justify-between pt-2 text-[14px] text-muted" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span>
            {title} {rows.length}
          </span>
          <span aria-hidden>{open ? "▴" : "▾"}</span>
        </button>
      )}
      {open && (
        <ul className="space-y-2">
          {rows.map((row) => (
            <KeyCard key={row.name} row={row} vaultReady={sheet.vaultReady} act={act} />
          ))}
        </ul>
      )}
    </div>
  );
}

function KeyCard({ row, vaultReady, act }: { row: KeyRow; vaultReady: boolean; act: (body: Record<string, unknown>) => Promise<boolean> }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const status = statusOf(row);
  const badge = STATUS[status];
  const editable = row.canEnter && row.source !== "env";
  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    const ok = await act(body);
    setBusy(false);
    if (ok) setValue("");
  };

  return (
    <li className="space-y-2 rounded-xl border border-line p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-all font-mono text-[13px]">{row.name}</p>
          <p className="text-[13px] text-muted">
            {row.group}
            {row.modules.length > 0 && ` · 모듈 ${row.modules.join("·")}`}
            {row.source === "vault" && " · 키 시트"}
            {row.source === "env" && " · 환경 변수"}
          </p>
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[12px] ${badge.tone}`}>{badge.label}</span>
      </div>
      <p className="text-[14px]">{row.purpose}</p>
      {status !== "env" && status !== "vault" && <p className="text-[13px] text-muted">없으면: {row.without}</p>}
      {row.lastCheck?.ok === false && row.lastCheck.error === "UNREACHABLE" && <p className="text-[13px] text-rose">서비스에 닿지 못해 확인 못 함</p>}

      {editable && (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (value.trim()) run({ action: "keys.save", name: row.name, value });
          }}
        >
          <input
            className={`${inputClass} py-2 font-mono text-[14px]`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label={row.name}
            placeholder={row.source === "vault" ? "바꿀 때만" : (row.format ?? "")}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button className="h-11 shrink-0" disabled={busy || !value.trim()}>
            {row.check ? "확인 후 저장" : "저장"}
          </Button>
        </form>
      )}

      {!editable && row.source === "missing" && (
        <p className="text-[13px] text-muted">
          {row.kind === "linked" ? "Vercel에서 연결" : row.storeIn === "vault" && !vaultReady ? "KEYS_SECRET을 넣으면 여기서 입력" : "Vercel 환경 변수에 넣고 다시 배포"}
        </p>
      )}

      {row.kind === "generated" && row.source === "missing" && (row.generateBytes || row.generateWith) && (
        <div className="space-y-1.5">
          {row.generateBytes ? (
            made ? (
              <div className="flex gap-2">
                <input className={`${inputClass} py-2 font-mono text-[13px]`} readOnly value={made} onFocus={(e) => e.target.select()} aria-label={`${row.name} 값`} />
                <Button
                  tone="quiet"
                  className="h-11 shrink-0"
                  onClick={async () => {
                    setCopied(await copyText(made));
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  {copied ? "복사함" : "복사"}
                </Button>
              </div>
            ) : (
              <Button tone="quiet" className="h-10" onClick={() => setMade(randomSecret(row.generateBytes!))}>
                만들기
              </Button>
            )
          ) : (
            <p className="font-mono text-[13px] text-muted">{row.generateWith}</p>
          )}
        </div>
      )}

      {(row.issue || row.permission || row.cost) && row.source === "missing" && (
        <dl className="space-y-0.5 text-[13px] text-muted">
          {row.issue && (
            <div className="flex gap-2">
              <dt className="shrink-0">발급</dt>
              <dd>
                {row.issue.url ? (
                  <a className="underline" href={row.issue.url} target="_blank" rel="noopener">
                    {row.issue.how}
                  </a>
                ) : (
                  row.issue.how
                )}
              </dd>
            </div>
          )}
          {row.permission && (
            <div className="flex gap-2">
              <dt className="shrink-0">권한</dt>
              <dd>{row.permission}</dd>
            </div>
          )}
          {row.cost && (
            <div className="flex gap-2">
              <dt className="shrink-0">비용</dt>
              <dd>{row.cost}</dd>
            </div>
          )}
        </dl>
      )}

      {row.source !== "missing" && (row.check || row.source === "vault") && (
        <div className="flex gap-3 text-[13px]">
          {row.check && (
            <button className="text-muted underline disabled:opacity-40" disabled={busy} onClick={() => run({ action: "keys.check", name: row.name })}>
              다시 확인
            </button>
          )}
          {row.source === "vault" && (
            <button className="text-rose underline disabled:opacity-40" disabled={busy} onClick={() => run({ action: "keys.remove", name: row.name })}>
              지우기
            </button>
          )}
        </div>
      )}
    </li>
  );
}
