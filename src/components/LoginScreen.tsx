"use client";

import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  AccountRequestError,
  fetchAuthConfig,
  googleLogin,
  passkeyLogin,
  passkeySupported,
  passwordLogin,
  passwordSignup,
  recoveryLogin,
  startEmailLogin,
  startOAuth,
  takeOAuthReturn,
  verifyEmailLogin,
} from "@community/core/account/client.ts";
import type { AuthConfig, OAuthProvider } from "@community/core/account/shared.ts";
import { Button, ErrorLine, Field, inputClass } from "./ui";
import { FingerprintIcon } from "./account/FingerprintIcon";

const OAUTH_LABEL: Record<OAuthProvider, string> = { apple: "Apple로 계속", kakao: "카카오로 계속", github: "GitHub로 계속" };

type Mode = "home" | "login" | "signup" | "email" | "recovery";

/**
 * 로그인. 위에서부터: 패스키(지문·얼굴·패턴·PIN) → Google · Apple · 카카오 → 작은 글씨로 아이디·복구 코드·이메일.
 * 서버에 켜진 방식만 보인다(/api/account/config). Apple·카카오는 웹 주소를 오가는 방식이라 웹에서만.
 * onStart: 손님 모드처럼 "새로 시작"을 둘 때(앱이 넘김). 없으면 아이디로 새로 가입.
 */
export function LoginScreen({ headline, onStart }: { headline: string[]; onStart?: () => Promise<void> }) {
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [canPasskey, setCanPasskey] = useState(false);
  const [picked, setMode] = useState<Mode>("home");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  // 바깥 로그인에서 오류로 돌아왔으면 처음부터 보인다(account/client.ts refreshAccount가 먼저 읽어 둠).
  const [error, setError] = useState<unknown>(() => {
    const returned = takeOAuthReturn();
    return returned?.kind === "error" ? new AccountRequestError(returned.code as never) : null;
  });

  useEffect(() => {
    void fetchAuthConfig().then(setConfig);
    void passkeySupported().then(setCanPasskey);
  }, []);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const native = Capacitor.isNativePlatform();
  const oauth = native ? [] : (config?.oauth ?? []).filter((provider) => provider !== "github");
  const passkey = Boolean(config?.passkey && canPasskey);
  // 첫 화면에 올릴 버튼이 없으면(아이디·비밀번호만 켠 서버) 바로 아이디 로그인.
  const homeEmpty = config && !passkey && !onStart && !config.googleClientId && oauth.length === 0;
  const mode: Mode = picked === "home" && homeEmpty && config.password ? "login" : picked;
  const noMethod = config && !config.password && !config.email && !config.googleClientId && !passkey && oauth.length === 0 && !onStart;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 pb-10 pt-[18vh]">
      <h1 className="font-serif text-[40px] leading-[1.15] text-ink">
        {headline.map((line, i) => (
          <span key={i} className="block">
            {line}
          </span>
        ))}
      </h1>

      <div className="mt-auto space-y-4 pt-12">
        {noMethod && <p className="text-[14px] text-muted">서버에 로그인 방식이 켜져 있지 않아요. README의 환경 변수를 확인해 주세요.</p>}

        {mode === "home" && (
          <>
            {passkey && (
              <Button className="flex w-full items-center justify-center gap-2" disabled={busy} onClick={() => run(passkeyLogin)}>
                <FingerprintIcon className="h-5 w-5" /> 지문·얼굴로 로그인
              </Button>
            )}
            {onStart && (
              <Button tone={passkey ? "quiet" : "primary"} className="w-full" disabled={busy} onClick={() => run(onStart)}>
                새로 시작
              </Button>
            )}
            {(config?.googleClientId || oauth.length > 0) && (passkey || onStart) && (
              <div className="flex items-center gap-3 text-[13px] text-muted" aria-hidden>
                <span className="h-px flex-1 bg-line" /> 또는 <span className="h-px flex-1 bg-line" />
              </div>
            )}
            {config?.googleClientId && (
              <Button tone="quiet" className="w-full" disabled={busy} onClick={() => run(() => googleLogin(config.googleClientId!))}>
                Google로 계속
              </Button>
            )}
            {oauth.map((provider) => (
              <Button key={provider} tone="quiet" className="w-full" disabled={busy} onClick={() => run(() => startOAuth(provider))}>
                {OAUTH_LABEL[provider]}
              </Button>
            ))}
          </>
        )}

        {(mode === "login" || mode === "signup") && config?.password && (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => (mode === "login" ? passwordLogin(username, password) : passwordSignup(username, password)));
            }}
          >
            <Field label="아이디">
              <input className={inputClass} autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
            </Field>
            <Field label="비밀번호">
              <input
                className={inputClass}
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Button className="w-full" disabled={busy || !username || !password}>
              {mode === "login" ? "로그인" : "가입하기"}
            </Button>
          </form>
        )}

        {mode === "recovery" && (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => recoveryLogin(recovery));
            }}
          >
            <Field label="복구 코드">
              <input
                className={`${inputClass} font-mono uppercase tracking-[0.2em]`}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="XXXX XXXX XXXX"
                value={recovery}
                onChange={(e) => setRecovery(e.target.value)}
              />
            </Field>
            <Button className="w-full" disabled={busy || recovery.replace(/[\s-]/g, "").length !== 12}>
              로그인
            </Button>
          </form>
        )}

        {mode === "email" && (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!codeSent) void run(async () => { await startEmailLogin(email, "ko"); setCodeSent(true); });
              else void run(() => verifyEmailLogin(email, code));
            }}
          >
            <Field label="이메일">
              <input className={inputClass} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            {codeSent && (
              <Field label="받은 코드 6자리">
                <input className={inputClass} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
              </Field>
            )}
            <Button className="w-full" disabled={busy || !email || (codeSent && code.length !== 6)}>
              {codeSent ? "로그인" : "코드 받기"}
            </Button>
          </form>
        )}

        <ErrorLine error={error} />

        <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 pt-1 text-[14px] text-muted">
          {mode !== "home" && !homeEmpty && <button onClick={() => setMode("home")}>처음으로</button>}
          {config?.password && mode !== "login" && <button onClick={() => setMode("login")}>아이디로 로그인</button>}
          {config?.password && !onStart && mode !== "signup" && <button onClick={() => setMode("signup")}>새로 가입</button>}
          {config?.password && mode !== "recovery" && <button onClick={() => setMode("recovery")}>복구 코드</button>}
          {config?.email && mode !== "email" && <button onClick={() => setMode("email")}>이메일로</button>}
        </div>
      </div>
    </main>
  );
}
