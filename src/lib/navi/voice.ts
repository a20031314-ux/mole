/**
 * 이동식 에이전트 비서 — 말로 시키기(누르고 있는 동안 듣기)와 답 읽어 주기. 브라우저 Web Speech API만 쓴다(서버·키 없음).
 * 듣기를 못 하는 곳(일부 웹뷰·파이어폭스)에서는 voiceSupported()가 false — 화면은 마이크 버튼을 숨긴다.
 * 듣는 글은 이 브라우저(기기)의 음성 인식이 처리하고, 서비스 서버에는 가지 않는다(보낸 글만 간다).
 */

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const voiceSupported = () => ctor() !== null;

export type Listening = { stop: () => void; cancel: () => void };

/**
 * 듣기 시작. onText = 지금까지 들은 글(중간 글 포함), onDone = 끝(멈춤·말이 끝남) 때 마지막 글. 오류면 onDone("", 오류).
 */
export function listen(lang: string, onText: (text: string) => void, onDone: (text: string, error?: string) => void): Listening | null {
  const Ctor = ctor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = true;
  let text = "";
  let failed: string | undefined;
  let canceled = false;
  rec.onresult = (event) => {
    text = Array.from(event.results)
      .map((r) => r[0]?.transcript ?? "")
      .join("")
      .trim();
    onText(text);
  };
  rec.onerror = (event) => {
    failed = event.error;
  };
  rec.onend = () => {
    if (canceled) return;
    onDone(failed && !text ? "" : text, failed && !text ? failed : undefined);
  };
  try {
    rec.start();
  } catch {
    return null;
  }
  return {
    stop: () => rec.stop(),
    cancel: () => {
      canceled = true;
      rec.abort();
    },
  };
}

/** 짧은 답을 읽어 준다(말로 시켰을 때만). */
export function speak(text: string, lang: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !text) return;
  window.speechSynthesis.cancel();
  const say = new SpeechSynthesisUtterance(text.slice(0, 200));
  say.lang = lang;
  window.speechSynthesis.speak(say);
}

/** 듣기 오류 → 화면 글. */
export const VOICE_ERROR: Record<string, string> = {
  "not-allowed": "마이크 권한이 꺼져 있어요",
  "service-not-allowed": "마이크 권한이 꺼져 있어요",
  "no-speech": "말이 들리지 않았어요",
  "audio-capture": "마이크를 찾지 못했어요",
  network: "음성 인식에 닿지 않아요",
};
