"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { MODULES } from "@/lib/modules";
import { TEMPLATES } from "@/lib/templates";
import { ALL_KEYS } from "@/lib/keys/registry";
import { serviceState, servicesFor, withRequires, type ServiceNeed } from "@/lib/compose";
import type { KeyRow } from "@/lib/keys/sheet";
import { Button, ErrorLine, Field, inputClass } from "../ui";
import { keyStore, ops } from "./opsClient";

/**
 * 모듈 조합 화면(/build) — 출발점(업종 템플릿) → 모듈 고르기 → 필요한 외부 서비스·키 → 데모 앱(가게) 만들기.
 * 고르고 보는 것은 누구나(목록은 코드에 있는 명세 그대로), 키 상태 읽기·만들기는 운영자 키가 있을 때만(/api/ops).
 */
type Source = "env" | "vault" | "missing";

export function BuildScreen() {
  const opsKey = useSyncExternalStore(keyStore.subscribe, keyStore.read, () => null);
  const [template, setTemplate] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [sources, setSources] = useState<Record<string, Source> | null>(null);

  const on = useMemo(() => withRequires(picked, MODULES), [picked]);
  const services = useMemo(() => servicesFor(on, MODULES, ALL_KEYS), [on]);
  const count = MODULES.filter((m) => on[m.id]).length;

  useEffect(() => {
    if (!opsKey) return;
    let alive = true;
    ops<{ keys: KeyRow[] }>(opsKey, { action: "keys" }).then(
      (r) => alive && setSources(Object.fromEntries(r.keys.map((k) => [k.name, k.source]))),
      () => alive && setSources(null),
    );
    return () => {
      alive = false;
    };
  }, [opsKey]);

  const pickTemplate = (id: string) => {
    const next = template === id ? null : id;
    setTemplate(next);
    const found = TEMPLATES.find((t) => t.id === next);
    setPicked(found ? Object.fromEntries(Object.entries(found.modules).filter(([, v]) => v)) : {});
  };

  return (
    <main className="mx-auto w-full max-w-4xl px-5 pb-32 pt-10 md:pb-16">
      <header className="mb-6 flex items-baseline justify-between">
        <h1 className="font-serif text-[28px]">앱 만들기</h1>
        <a className="text-[14px] text-muted" href="/ops">
          운영자
        </a>
      </header>

      <div className="grid gap-6 md:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <section className="space-y-3" aria-labelledby="start">
            <h2 id="start" className="text-[15px] text-muted">
              출발점
            </h2>
            <div className="-mx-1 flex flex-wrap gap-2 px-1">
              {TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={template === t.id}
                  onClick={() => pickTemplate(t.id)}
                  className={`rounded-full border px-3.5 py-1.5 text-[14px] transition ${template === t.id ? "border-marigold bg-marigold/15 text-marigold" : "border-line text-muted hover:text-ink"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-3" aria-labelledby="mods">
            <h2 id="mods" className="text-[15px] text-muted">
              모듈 {count > 0 && <span className="text-ink">{count}</span>}
            </h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {MODULES.map((mod) => {
                const selected = Boolean(on[mod.id]);
                const forced = selected && !picked[mod.id];
                const extra = servicesFor({ [mod.id]: true }, MODULES, ALL_KEYS).filter((s) => s.modules.includes(mod.id));
                return (
                  <li key={mod.id}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      disabled={forced}
                      onClick={() => setPicked((p) => ({ ...p, [mod.id]: !p[mod.id] }))}
                      className={`flex h-full w-full flex-col gap-1 rounded-xl border p-3 text-left transition ${selected ? "border-marigold bg-marigold/10" : "border-line hover:bg-surface"}`}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="text-[15px]">{mod.label}</span>
                        <span aria-hidden className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[12px] ${selected ? "border-marigold bg-marigold text-night" : "border-line"}`}>
                          {selected ? "✓" : ""}
                        </span>
                      </span>
                      <span className="text-[13px] text-muted">{mod.summary}</span>
                      {(extra.length > 0 || forced) && (
                        <span className="mt-1 text-[12px] text-muted">
                          {forced ? "다른 모듈이 필요로 함" : `+ ${extra.map((s) => s.service).join(", ")}`}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <aside className="space-y-5 md:sticky md:top-6 md:self-start">
          <section className="space-y-2" aria-labelledby="svc">
            <h2 id="svc" className="text-[15px] text-muted">
              필요한 서비스
            </h2>
            <ul className="space-y-2">
              {services.map((need) => (
                <ServiceRow key={need.service} need={need} sources={sources} />
              ))}
              <li className="rounded-xl border border-line px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[15px]">Vercel</span>
                  <span className="text-[12px] text-muted">호스팅</span>
                </div>
              </li>
            </ul>
            {opsKey && (
              <a className="inline-block pt-1 text-[14px] text-marigold" href="/ops">
                키 시트에서 넣기 →
              </a>
            )}
          </section>

          <CreateForm opsKey={opsKey} on={on} template={template} disabled={count === 0} />
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-night/95 px-5 py-3 backdrop-blur md:hidden">
        <a href="#create" className="flex h-12 items-center justify-between rounded-full bg-marigold px-5 text-[15px] font-semibold text-night">
          <span>
            모듈 {count} · 서비스 {services.length + 1}
          </span>
          <span>만들기 ↓</span>
        </a>
      </div>
    </main>
  );
}

function ServiceRow({ need, sources }: { need: ServiceNeed; sources: Record<string, Source> | null }) {
  const state = sources ? serviceState(need, sources) : null;
  const badge = !need.required
    ? { text: "선택", tone: "border-line text-muted" }
    : !state
      ? { text: "필요", tone: "border-line text-ink" }
      : state.ready
        ? { text: "연결됨", tone: "border-marigold/50 text-marigold" }
        : { text: `입력 필요 ${state.missing.length}`, tone: "border-rose/50 bg-rose/10 text-rose" };
  return (
    <li className="space-y-1 rounded-xl border border-line px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[15px]">{need.service}</span>
        <span className={`rounded-full border px-2.5 py-0.5 text-[12px] ${badge.tone}`}>{badge.text}</span>
      </div>
      <p className="text-[12px] text-muted">
        {[need.base ? "모든 앱" : "", need.modules.length ? `모듈 ${need.modules.join("·")}` : ""].filter(Boolean).join(" + ")} · 키 {need.keys.length}
      </p>
      {state && !state.ready && need.required && <p className="break-all font-mono text-[12px] text-muted">{state.missing.join(", ")}</p>}
    </li>
  );
}

function CreateForm({ opsKey, on, template, disabled }: { opsKey: string | null; on: Record<string, boolean>; template: string | null; disabled: boolean }) {
  const [draftKey, setDraftKey] = useState("");
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [made, setMade] = useState<string | null>(null);

  if (made) {
    const appUrl = `${window.location.origin}/?t=${encodeURIComponent(made)}`;
    return (
      <section id="create" className="space-y-3 rounded-2xl border border-marigold/60 p-4">
        <h2 className="font-serif text-[20px]">만들었어요</h2>
        <p className="break-all font-mono text-[13px]">{appUrl}</p>
        <div className="flex flex-wrap gap-2">
          <a className="inline-flex h-11 items-center rounded-full bg-marigold px-5 text-[15px] font-semibold text-night" href={appUrl} target="_blank" rel="noopener">
            앱 열기
          </a>
          <a className="inline-flex h-11 items-center rounded-full border border-line px-5 text-[15px]" href="/ops">
            키 시트
          </a>
        </div>
      </section>
    );
  }

  return (
    <section id="create" className="space-y-3 rounded-2xl border border-line p-4">
      <h2 className="font-serif text-[20px]">데모 앱 만들기</h2>
      {!opsKey ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (draftKey.trim()) keyStore.set(draftKey.trim());
          }}
        >
          <Field label="운영자 키">
            <input className={inputClass} type="password" autoComplete="off" value={draftKey} onChange={(e) => setDraftKey(e.target.value)} />
          </Field>
          <Button className="w-full" tone="quiet">
            들어가기
          </Button>
        </form>
      ) : (
        <form
          className="space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const modules = Object.fromEntries(MODULES.map((m) => [m.id, Boolean(on[m.id])]));
              await ops(opsKey, { action: "create", id, template: template ?? undefined, brand: name.trim() ? { name: name.trim() } : {}, modules });
              setMade(id);
            } catch (caught) {
              setError(caught);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="앱 이름">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder={TEMPLATES.find((t) => t.id === template)?.brand.name ?? ""} />
          </Field>
          <Field label="주소 이름(영문 소문자·숫자·-)">
            <input
              className={`${inputClass} font-mono`}
              value={id}
              onChange={(e) => setId(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 32))}
              autoCapitalize="off"
              spellCheck={false}
            />
          </Field>
          <ErrorLine error={error} />
          <Button className="w-full" disabled={busy || disabled || id.length < 2}>
            {busy ? "만드는 중…" : "만들기"}
          </Button>
        </form>
      )}
    </section>
  );
}
