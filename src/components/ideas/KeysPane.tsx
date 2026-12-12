"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError } from "@community/core/api.ts";
import type { RoomView } from "@/lib/ideas/client";
import type { EnvKeyRow, PlaceState } from "@/lib/ideas/envScan";
import { keysApi, type KeyEntry, type KeysView, type SaveResult } from "@/lib/ideas/keysClient";
import { Button, Chip, inputClass } from "../ui";

/**
 * 방 "만들기 › 키" — 저장소 코드가 읽는 API 키 자리(서버 lib/server/roomKeys.ts가 찾음)를 서비스별로 보여 주고,
 * 값을 넣으면 Vercel 환경 변수·GitHub Secrets에 바로 넣고 Production을 다시 배포한다. 값은 서버 어디에도 남지 않는다.
 * 줄을 누르면: 쓰는 곳(저장소 링크) · 발급 링크 · 입력칸(자동 생성 키는 만들기) · 넣을 곳(Vercel·GitHub).
 */

type Props = { view: RoomView };
type Draft = { value: string; vercel: boolean; github: boolean };

const ERRORS: Record<string, string> = {
  VAULT_NOT_READY: "서버에 KEYS_SECRET이 없어요",
  BAD_TOKEN: "토큰 모양이 아니에요",
  BAD_PROJECT: "프로젝트·팀 이름이 맞지 않아요",
  TOKEN_REJECTED: "토큰이 거절됐어요(권한 확인)",
  PROJECT_NOT_FOUND: "이 저장소에 연결된 Vercel 프로젝트가 없어요",
  PROJECT_OTHER_REPO: "다른 저장소에 연결된 프로젝트예요",
  VERCEL_UNREACHABLE: "Vercel에 닿지 않아요",
  GITHUB_UNREACHABLE: "GitHub에 닿지 않아요",
  VERCEL_NOT_CONNECTED: "Vercel 연결이 필요해요",
  GITHUB_NOT_CONNECTED: "GitHub 연결이 필요해요",
  REPO_NO_ACCESS: "저장소를 읽을 수 없어요",
  NO_REPO: "저장소가 없어요",
  BAD_FORMAT: "형식이 맞지 않아요",
  GITHUB_RESERVED: "GITHUB_로 시작하는 이름은 Secrets에 못 넣어요",
  NO_DEST: "넣을 곳을 고르세요",
  TOO_MANY: "오늘 넣을 수 있는 수를 넘었어요",
  VERCEL_FAILED: "Vercel 실패",
  GITHUB_FAILED: "GitHub 실패",
  NO_DEPLOYMENT: "다시 배포할 Production 배포가 없어요",
  REDEPLOY_FAILED: "다시 배포 실패",
  NETWORK: "서버에 닿지 않아요",
};
const errText = (code: string) => ERRORS[code] ?? "문제가 생겼어요";
const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : "NETWORK");

const KIND_LABEL: Partial<Record<EnvKeyRow["kind"], string>> = { public: "공개", generated: "자동 생성", setting: "설정값", linked: "연결" };

/** 무작위 비밀(base64url). */
function randomSecret(bytes: number): string {
  const buf = new Uint8Array(Math.max(16, Math.min(bytes, 64)));
  crypto.getRandomValues(buf);
  return btoa(String.fromCharCode(...buf)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function Place({ label, state, active }: { label: string; state: PlaceState; active: boolean }) {
  if (!active && state !== "set") return null;
  const tone = state === "set" ? "border-marigold text-marigold" : state === "missing" ? "border-rose/60 text-rose" : "border-line text-muted";
  const mark = state === "set" ? "✓" : state === "missing" ? "✕" : "?";
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[12px] tabular-nums ${tone}`} aria-label={`${label} ${state === "set" ? "있음" : state === "missing" ? "없음" : "모름"}`}>
      {label} {mark}
    </span>
  );
}

export function KeysPane({ view }: Props) {
  const id = view.card.id;
  const repo = view.room.repo;
  const [data, setData] = useState<KeysView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<"todo" | "all">("todo");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [redeploy, setRedeploy] = useState(true);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [connect, setConnect] = useState<"vercel" | "github" | null>(null);
  const [form, setForm] = useState({ token: "", project: "", team: "" });

  const load = useCallback(
    async (force = false) => {
      setBusy(true);
      setError("");
      try {
        setData(await keysApi.get(id, force));
      } catch (e) {
        setError(codeOf(e));
      } finally {
        setBusy(false);
      }
    },
    [id],
  );
  // 처음 한 번 — 저장소를 훑는 동안 busy(처음 값 true).
  useEffect(() => {
    let alive = true;
    keysApi
      .get(id)
      .then((v) => alive && setData(v))
      .catch((e) => alive && setError(codeOf(e)))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [id]);

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const todo = rows.filter((r) => r.todo);
  const list = filter === "todo" && todo.length > 0 ? todo : rows;
  const groups = useMemo(() => {
    const out = new Map<string, EnvKeyRow[]>();
    for (const r of list) out.set(r.service || "기타", [...(out.get(r.service || "기타") ?? []), r]);
    return [...out.entries()];
  }, [list]);
  const ready = Object.entries(drafts).filter(([, d]) => d.value.trim());

  const draftOf = (r: EnvKeyRow): Draft => drafts[r.name] ?? { value: "", vercel: r.toVercel || !r.toGithub, github: r.toGithub };
  const setDraft = (r: EnvKeyRow, patch: Partial<Draft>) => setDrafts((old) => ({ ...old, [r.name]: { ...draftOf(r), ...patch } }));

  const doConnect = async () => {
    if (!connect) return;
    setBusy(true);
    setError("");
    try {
      if (connect === "vercel") await keysApi.connectVercel(id, form.token, form.project, form.team);
      else await keysApi.connectGithub(id, form.token);
      setConnect(null);
      setForm({ token: "", project: "", team: "" });
      await load();
    } catch (e) {
      setError(codeOf(e));
      setBusy(false);
    }
  };

  const doDisconnect = async (which: "vercel" | "github") => {
    setBusy(true);
    try {
      await keysApi.disconnect(id, which);
      await load();
    } catch (e) {
      setError(codeOf(e));
      setBusy(false);
    }
  };

  const doSave = async () => {
    const entries: KeyEntry[] = ready.map(([name, d]) => ({ name, value: d.value, vercel: d.vercel, github: d.github }));
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const saved = await keysApi.save(id, entries, redeploy);
      setResult(saved);
      // 들어간 값은 화면에서도 바로 지운다.
      setDrafts((old) => {
        const next = { ...old };
        for (const r of saved.results) if ((r.vercel === "ok" || r.vercel === "skip") && (r.github === "ok" || r.github === "skip")) delete next[r.name];
        return next;
      });
      await load();
    } catch (e) {
      const code = codeOf(e);
      const name = e instanceof ApiError && typeof e.data.name === "string" ? e.data.name : "";
      setError(name ? `${name}:${code}` : code);
      setBusy(false);
    }
  };

  const errLine = error.includes(":") ? `${error.split(":")[0]} · ${errText(error.split(":")[1])}` : error ? errText(error) : "";
  const fileUrl = (path: string, line: number) => `https://github.com/${repo}/blob/${data?.scan.sha || "HEAD"}/${path.split("/").map(encodeURIComponent).join("/")}#L${line}`;
  const resultOf = (name: string) => result?.results.find((r) => r.name === name);

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-28">
      <section className="space-y-2">
        <h3 className="text-[13px] text-muted">연결</h3>
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          <li className="flex min-h-12 items-center gap-3 px-4 py-2">
            <span className="w-16 shrink-0 text-[15px]">Vercel</span>
            {data?.vercel.connected ? (
              <>
                <span className="min-w-0 flex-1 truncate text-[14px]">
                  {data.vercel.project} <span className="font-mono text-muted">{data.vercel.tail}</span>
                  {data.vercel.error && <span className="ms-2 text-rose">{errText(data.vercel.error)}</span>}
                </span>
                <button className="h-9 px-2 text-[13px] text-muted underline" disabled={busy} onClick={() => doDisconnect("vercel")}>
                  끊기
                </button>
              </>
            ) : (
              <>
                <span className="flex-1 text-[14px] text-muted">없음</span>
                <button className="h-9 px-2 text-[13px] text-marigold" onClick={() => setConnect(connect === "vercel" ? null : "vercel")}>
                  연결
                </button>
              </>
            )}
          </li>
          <li className="flex min-h-12 items-center gap-3 px-4 py-2">
            <span className="w-16 shrink-0 text-[15px]">GitHub</span>
            {data?.github.connected ? (
              <>
                <span className="min-w-0 flex-1 truncate text-[14px]">
                  Secrets <span className="font-mono text-muted">{data.github.tail}</span>
                  {data.github.error && <span className="ms-2 text-rose">{errText(data.github.error)}</span>}
                </span>
                <button className="h-9 px-2 text-[13px] text-muted underline" disabled={busy} onClick={() => doDisconnect("github")}>
                  끊기
                </button>
              </>
            ) : (
              <>
                <span className="flex-1 text-[14px] text-muted">{data?.github.via === "server" ? "읽기만" : "없음"}</span>
                <button className="h-9 px-2 text-[13px] text-marigold" onClick={() => setConnect(connect === "github" ? null : "github")}>
                  연결
                </button>
              </>
            )}
          </li>
        </ul>
        {data && !data.vaultReady && <p className="text-[13px] text-rose">{errText("VAULT_NOT_READY")}</p>}
        {connect && (
          <div className="space-y-2 rounded-2xl border border-line bg-surface p-4">
            <input
              className={inputClass}
              type="password"
              autoComplete="off"
              placeholder={connect === "vercel" ? "Vercel 토큰" : "GitHub 토큰"}
              value={form.token}
              onChange={(e) => setForm({ ...form, token: e.target.value })}
            />
            {connect === "vercel" && (
              <div className="grid grid-cols-2 gap-2">
                <input className={inputClass} placeholder="프로젝트(선택)" value={form.project} onChange={(e) => setForm({ ...form, project: e.target.value })} />
                <input className={inputClass} placeholder="팀(선택)" value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })} />
              </div>
            )}
            <div className="flex items-center gap-2">
              <a
                className="inline-flex h-10 items-center rounded-full border border-line px-4 text-[14px]"
                href={connect === "vercel" ? "https://vercel.com/account/settings/tokens" : "https://github.com/settings/personal-access-tokens/new"}
                target="_blank"
                rel="noreferrer"
              >
                토큰 만들기
              </a>
              {connect === "github" && <span className="text-[12px] text-muted">Secrets: Read and write</span>}
              <span className="flex-1" />
              <Button className="h-10" disabled={busy || !form.token.trim()} onClick={doConnect}>
                연결
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-[13px] text-muted">
            키 {data && <span className="tabular-nums">{todo.length > 0 ? `${todo.length} / ${rows.length}` : rows.length}</span>}
          </h3>
          {todo.length > 0 && todo.length < rows.length && (
            <div className="flex gap-1.5">
              <Chip on={filter === "todo"} onClick={() => setFilter("todo")}>
                넣을 것
              </Chip>
              <Chip on={filter === "all"} onClick={() => setFilter("all")}>
                전체
              </Chip>
            </div>
          )}
          <button className="h-9 px-2 text-[13px] text-muted underline" disabled={busy} onClick={() => load(true)}>
            다시
          </button>
        </div>
        {!data && busy && <p className="text-[13px] text-muted">찾는 중</p>}
        {data?.scan.error && <p className="text-[13px] text-rose">{errText(data.scan.error)}</p>}
        {data && !data.scan.error && rows.length === 0 && <p className="text-[13px] text-muted">찾은 키 없음 · 파일 {data.scan.files}</p>}
        {groups.map(([service, items]) => (
          <div key={service} className="space-y-1.5">
            <div className="flex items-center gap-2 pt-2">
              <span className="flex-1 text-[14px] font-semibold">{service}</span>
              {items[0].url && (
                <a className="text-[13px] text-marigold" href={items[0].url} target="_blank" rel="noreferrer">
                  발급
                </a>
              )}
            </div>
            <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
              {items.map((r) => {
                const d = draftOf(r);
                const res = resultOf(r.name);
                const expanded = open === r.name;
                return (
                  <li key={r.name}>
                    <button className="flex min-h-12 w-full items-center gap-2 px-4 py-2 text-start" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : r.name)}>
                      <span className={`min-w-0 flex-1 truncate font-mono text-[14px] ${r.todo ? "" : "text-muted"}`}>{r.name}</span>
                      {d.value.trim() && <span className="h-2 w-2 shrink-0 rounded-full bg-marigold" aria-label="입력함" />}
                      {KIND_LABEL[r.kind] && <span className="shrink-0 text-[12px] text-muted">{KIND_LABEL[r.kind]}</span>}
                      <Place label="Vercel" state={r.vercel} active={r.toVercel} />
                      <Place label="GitHub" state={r.github} active={r.toGithub} />
                    </button>
                    {res && (res.vercel !== "skip" || res.github !== "skip") && (
                      <p className="px-4 pb-2 text-[12px]">
                        {res.vercel !== "skip" && <span className={res.vercel === "ok" ? "text-marigold" : "text-rose"}>Vercel {res.vercel === "ok" ? "✓" : errText(res.vercel)} </span>}
                        {res.github !== "skip" && <span className={res.github === "ok" ? "text-marigold" : "text-rose"}>GitHub {res.github === "ok" ? "✓" : errText(res.github)}</span>}
                      </p>
                    )}
                    {expanded && (
                      <div className="space-y-3 border-t border-line px-4 py-3">
                        <ul className="space-y-0.5">
                          {r.where.map((w) => (
                            <li key={`${w.path}:${w.line}`}>
                              <a className="block truncate font-mono text-[12px] text-muted hover:text-ink" href={fileUrl(w.path, w.line)} target="_blank" rel="noreferrer">
                                {w.path}:{w.line}
                              </a>
                            </li>
                          ))}
                          {r.uses > r.where.length && <li className="text-[12px] text-muted tabular-nums">+{r.uses - r.where.length}</li>}
                        </ul>
                        {r.how && <p className="text-[12px] text-muted">{r.how}</p>}
                        <div className="flex gap-2">
                          <input
                            className={`${inputClass} font-mono`}
                            type={shown[r.name] ? "text" : "password"}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="값"
                            value={d.value}
                            onChange={(e) => setDraft(r, { value: e.target.value })}
                          />
                          <button className="shrink-0 px-2 text-[13px] text-muted underline" onClick={() => setShown({ ...shown, [r.name]: !shown[r.name] })}>
                            {shown[r.name] ? "가리기" : "보기"}
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Chip on={d.vercel} onClick={() => setDraft(r, { vercel: !d.vercel })}>
                            Vercel
                          </Chip>
                          <Chip on={d.github} onClick={() => setDraft(r, { github: !d.github })}>
                            GitHub
                          </Chip>
                          <span className="flex-1" />
                          {r.generateBytes > 0 && (
                            <button className="h-9 rounded-full border border-line px-3 text-[13px]" onClick={() => setDraft(r, { value: randomSecret(r.generateBytes) })}>
                              만들기
                            </button>
                          )}
                          {!r.generateBytes && r.url && (
                            <a className="inline-flex h-9 items-center rounded-full border border-line px-3 text-[13px]" href={r.url} target="_blank" rel="noreferrer">
                              발급
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {data?.scan.capped && <p className="text-[12px] text-muted">파일 {data.scan.files}개까지</p>}
      </section>

      {result?.redeploy && (
        <p className={`text-[14px] ${result.redeploy.ok ? "" : "text-rose"}`}>
          {result.redeploy.ok ? (
            <a className="text-marigold underline" href={result.redeploy.url} target="_blank" rel="noreferrer">
              다시 배포 중
            </a>
          ) : (
            errText(result.redeploy.error)
          )}
        </p>
      )}
      {errLine && (
        <p role="alert" className="text-[14px] text-rose">
          {errLine}
        </p>
      )}

      {ready.length > 0 && (
        <div className="sticky bottom-0 -mx-4 flex items-center gap-3 border-t border-line bg-night px-4 py-3">
          <label className="flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={redeploy} onChange={(e) => setRedeploy(e.target.checked)} />
            다시 배포
          </label>
          <span className="flex-1" />
          <Button className="h-11" disabled={busy} onClick={doSave}>
            {ready.length}개 넣기
          </Button>
        </div>
      )}
    </div>
  );
}
