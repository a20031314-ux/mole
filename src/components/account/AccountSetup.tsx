"use client";

import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  checkHandle,
  createRecoveryCode,
  fetchAuthConfig,
  passkeySupported,
  registerPasskey,
  saveBirth,
  saveHandle,
  startOAuth,
  type HandleCheck,
} from "@community/core/account/client.ts";
import { HANDLE_MAX, normalizeHandle, randomHandle, type OAuthProvider, type PublicAccount } from "@community/core/account/shared.ts";
import { Button, ErrorLine, Field, inputClass } from "../ui";
import { FingerprintIcon } from "./FingerprintIcon";

/**
 * 계정 지키기(손님으로 시작한 뒤): 아이디(@핸들, 이름으로 못 만들면 무작위로 미리 채움) → 생일(빈 칸이 있을 때만, 카카오가 준 값은 미리 채움) → 지문·얼굴(패스키) → 복구 코드·예비 로그인.
 * 앱이 첫 화면 다음에 띄운다(예: 핸들이 없는 계정). 패스키를 못 쓰는 기기는 그 단계를 건너뛴다.
 * 각 단계는 따로도 쓴다(LoginManage의 아이디 바꾸기 = HandleStep).
 */
export function AccountSetup({
  account,
  onHandleSaved,
  onDone,
}: {
  account: PublicAccount;
  /** 핸들을 정한 순간(앱이 "남은 단계 있음"을 기억해 새로 고쳐도 이어서 띄우게). */
  onHandleSaved?: () => void;
  onDone: () => void;
}) {
  const birthDone = Boolean(account.birth?.year && account.birth.monthDay);
  const [picked, setStep] = useState<"handle" | "birth" | "passkey" | "recovery">(account.handle ? (birthDone ? "passkey" : "birth") : "handle");
  const [canPasskey, setCanPasskey] = useState<boolean | null>(null);

  useEffect(() => {
    void Promise.all([fetchAuthConfig(), passkeySupported()]).then(([config, supported]) => setCanPasskey(Boolean(config.passkey && supported)));
  }, []);

  // 패스키를 못 쓰는 기기는 복구 코드로 바로.
  const step = picked === "passkey" && canPasskey === false ? "recovery" : picked;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 pb-10 pt-12">
      {step === "handle" && (
        <>
          <h1 className="mb-8 font-serif text-[32px] leading-tight">아이디</h1>
          <HandleStep
            current={account.handle ?? null}
            seed={account.profile.nickname}
            submitLabel="다음"
            onSaved={() => {
              onHandleSaved?.();
              setStep(birthDone ? "passkey" : "birth");
            }}
          />
        </>
      )}
      {step === "birth" && (
        <>
          <h1 className="mb-8 font-serif text-[32px] leading-tight">생일</h1>
          <BirthStep account={account} submitLabel="다음" onDone={() => setStep("passkey")} skippable />
        </>
      )}
      {step === "passkey" && canPasskey && <PasskeyStep onDone={() => setStep("recovery")} />}
      {step === "recovery" && <RecoveryStep onDone={onDone} />}
    </main>
  );
}

/** @핸들 정하기: 칠 때마다 쓸 수 있는지 보고, 이미 있으면 후보를 보인다. */
export function HandleStep({
  current,
  seed = "",
  submitLabel = "저장",
  onSaved,
}: {
  current: string | null;
  seed?: string;
  submitLabel?: string;
  onSaved: (account: PublicAccount) => void;
}) {
  // 이름으로 못 만들면(한글 이름 등) 무작위 아이디를 미리 채운다 — 그대로 "다음"을 눌러도 된다.
  const [value, setValue] = useState(() => current ?? normalizeHandle(seed) ?? randomHandle());
  const [check, setCheck] = useState<HandleCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const seq = useRef(0);
  const handle = normalizeHandle(value);

  useEffect(() => {
    const mine = ++seq.current;
    if (!handle || handle === current) return;
    const timer = setTimeout(() => {
      void checkHandle(handle)
        .then((result) => mine === seq.current && setCheck(result))
        .catch(() => undefined);
    }, 300);
    return () => clearTimeout(timer);
  }, [handle, current]);

  const shown = check && check.handle === handle ? check : null;
  const state = !value ? null : !handle ? "invalid" : handle === current ? "mine" : shown ? (shown.available ? "ok" : shown.handle ? "taken" : "invalid") : "checking";

  async function save(next: string) {
    setBusy(true);
    setError(null);
    try {
      onSaved(await saveHandle(next));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (handle && (state === "ok" || state === "mine")) void save(handle);
      }}
    >
      <label className="block">
        <span className="sr-only">아이디</span>
        <div className="flex items-center rounded-2xl border border-line bg-surface px-4 focus-within:border-marigold">
          <span className="text-[17px] text-muted">@</span>
          <input
            className="w-full bg-transparent px-1 py-3 text-[17px] text-ink focus:outline-none focus-visible:outline-none"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={HANDLE_MAX + 1}
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/^@/, "").toLowerCase())}
          />
        </div>
      </label>
      <p className={`mt-2 min-h-[20px] text-[13px] ${state === "ok" || state === "mine" ? "text-marigold" : "text-muted"}`}>
        {state === "ok" && "사용 가능"}
        {state === "taken" && "이미 쓰는 아이디"}
        {state === "invalid" && "영문 소문자·숫자·_·. 3~20자"}
      </p>
      {state === "taken" && shown && shown.suggestions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {shown.suggestions.map((suggestion) => (
            <button key={suggestion} type="button" className="rounded-full border border-line px-3 py-1.5 text-[14px] text-ink hover:border-marigold" onClick={() => setValue(suggestion)}>
              @{suggestion}
            </button>
          ))}
        </div>
      )}
      {handle && (state === "ok" || state === "mine") && (
        <p className="mt-6 text-[14px] text-muted">
          <span className="text-ink">@{handle}</span> · {typeof window === "undefined" ? "" : window.location.host}/@{handle}
        </p>
      )}
      <ErrorLine error={error} />
      <Button className="mt-auto w-full" disabled={busy || !(state === "ok" || state === "mine")}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** 생일: 태어난 해 · 월 · 일. 바깥 로그인이 준 값은 미리 채워져 있다. 본인만 보인다. */
export function BirthStep({
  account,
  submitLabel = "저장",
  skippable = false,
  onDone,
}: {
  account: PublicAccount;
  submitLabel?: string;
  skippable?: boolean;
  onDone: () => void;
}) {
  const thisYear = new Date().getFullYear();
  const given = account.birth ?? null;
  const [year, setYear] = useState<string>(given?.year ? String(given.year) : "");
  const [month, setMonth] = useState<string>(given?.monthDay ? String(Number(given.monthDay.slice(0, 2))) : "");
  const [day, setDay] = useState<string>(given?.monthDay ? String(Number(given.monthDay.slice(2))) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const days = month ? new Date(Date.UTC(Number(year) || 2000, Number(month), 0)).getUTCDate() : 31;
  const ready = Boolean(year || (month && day)) && !(month && !day) && !(day && !month);

  return (
    <form
      className="flex flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        const monthDay = month && day ? `${month.padStart(2, "0")}${day.padStart(2, "0")}` : null;
        saveBirth(year ? Number(year) : null, monthDay)
          .then(onDone)
          .catch(setError)
          .finally(() => setBusy(false));
      }}
    >
      <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-3">
        <Field label="해">
          <select className={inputClass} value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">—</option>
            {Array.from({ length: 100 }, (_, i) => thisYear - 10 - i).map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </Field>
        <Field label="월">
          <select className={inputClass} value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">—</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </Field>
        <Field label="일">
          <select className={inputClass} value={Number(day) > days ? "" : day} onChange={(e) => setDay(e.target.value)}>
            <option value="">—</option>
            {Array.from({ length: days }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <ErrorLine error={error} />
      <Button className="mt-auto w-full" disabled={busy || !ready}>
        {submitLabel}
      </Button>
      {skippable && (
        <button type="button" className="mt-3 py-2 text-[14px] text-muted" onClick={onDone}>
          나중에
        </button>
      )}
    </form>
  );
}

/** 이 기기의 지문·얼굴·패턴·PIN을 등록한다. */
export function PasskeyStep({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <FingerprintIcon className="h-20 w-20 text-marigold" />
        <p className="font-serif text-[26px]">잠금 방식</p>
        <p className="text-[15px] text-muted">지문 · 얼굴 · 패턴 · PIN</p>
      </div>
      <ErrorLine error={error} />
      <Button
        className="mt-4 w-full"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          registerPasskey()
            .then(onDone)
            .catch(setError)
            .finally(() => setBusy(false));
        }}
      >
        등록
      </Button>
      <button className="mt-3 py-2 text-[14px] text-muted" onClick={onDone}>
        나중에
      </button>
    </div>
  );
}

/** 복구 코드를 한 번 보여 주고(복사·이미지로 저장), 예비 로그인(카카오·GitHub)을 이을 수 있게 한다. */
export function RecoveryStep({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [copied, setCopied] = useState(false);
  const [providers, setProviders] = useState<OAuthProvider[]>([]);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void createRecoveryCode().then(setCode).catch(setError);
    if (!Capacitor.isNativePlatform()) void fetchAuthConfig().then((config) => setProviders((config.oauth ?? []).filter((p) => p !== "apple")));
  }, []);

  return (
    <div className="flex flex-1 flex-col">
      <h1 className="mb-8 font-serif text-[32px] leading-tight">복구 코드</h1>
      <RecoveryCodeBox code={code} copied={copied} onCopied={() => setCopied(true)} />
      <ErrorLine error={error} />
      {providers.length > 0 && (
        <section className="mt-10 space-y-3">
          <h2 className="text-[14px] text-muted">예비 로그인 · 선택</h2>
          <div className="flex gap-3">
            {providers.map((provider) => (
              <Button key={provider} tone="quiet" className="flex-1" onClick={() => void startOAuth(provider, true).catch(setError)}>
                {provider === "kakao" ? "카카오 연결" : "GitHub 연결"}
              </Button>
            ))}
          </div>
        </section>
      )}
      <Button className="mt-auto w-full" disabled={!code} onClick={onDone}>
        저장함
      </Button>
    </div>
  );
}

/** 복구 코드 상자 + 복사 · 이미지로 저장. */
export function RecoveryCodeBox({ code, copied, onCopied }: { code: string | null; copied: boolean; onCopied: () => void }) {
  return (
    <div className="space-y-3">
      <p className="rounded-2xl border border-line bg-surface px-4 py-6 text-center font-mono text-[26px] tracking-[0.18em] text-ink" aria-live="polite">
        {code ?? "…"}
      </p>
      <div className="flex gap-3">
        <Button
          tone="quiet"
          className="flex-1"
          disabled={!code}
          onClick={() => void navigator.clipboard?.writeText(code ?? "").then(onCopied).catch(() => undefined)}
        >
          {copied ? "복사함" : "복사"}
        </Button>
        <Button tone="quiet" className="flex-1" disabled={!code} onClick={() => code && saveCodeImage(code)}>
          이미지로 저장
        </Button>
      </div>
    </div>
  );
}

/** 복구 코드를 PNG로 내려받는다(사진첩에 두게). 색은 화면 토큰에서 읽는다. */
function saveCodeImage(code: string) {
  const style = getComputedStyle(document.documentElement);
  const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 420;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = color("--night", "#111");
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color("--muted", "#999");
  ctx.font = "32px sans-serif";
  ctx.fillText(`${document.title} · 복구 코드`, 60, 100);
  ctx.fillStyle = color("--ink", "#eee");
  ctx.font = "bold 72px monospace";
  ctx.fillText(code, 60, 240);
  ctx.fillStyle = color("--muted", "#999");
  ctx.font = "26px sans-serif";
  ctx.fillText(new Date().toLocaleDateString("ko-KR"), 60, 340);
  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = "recovery-code.png";
  link.click();
}
