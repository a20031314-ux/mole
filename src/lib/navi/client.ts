/**
 * 이동식 에이전트 채팅 → 화면. 같은 페이지 안이면 신호(NAVI_GO)로 탭을 바꾸고, 다른 페이지면 주소로 간다.
 * 연 뒤 강조할 칸(focus)은 이 탭(sessionStorage)에 잠깐 남겨 새 페이지에서도 찾는다.
 */
export type NaviGo = { tab?: string };

const GO_EVENT = "navi:go";
const FOCUS_KEY = "navi.focus.v1";

export function onNaviGo(handler: (go: NaviGo) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<NaviGo>).detail ?? {});
  window.addEventListener(GO_EVENT, listener);
  return () => window.removeEventListener(GO_EVENT, listener);
}

/** href로 간다. 같은 경로면 페이지를 다시 읽지 않고 신호만. */
export function naviOpen(href: string, focus?: string) {
  const url = new URL(href, window.location.href);
  if (focus) sessionStorage.setItem(FOCUS_KEY, JSON.stringify({ focus, at: Date.now() }));
  if (url.origin === window.location.origin && url.pathname === window.location.pathname) {
    const tab = url.searchParams.get("tab") ?? undefined;
    window.dispatchEvent(new CustomEvent<NaviGo>(GO_EVENT, { detail: { tab } }));
    if (tab) {
      const here = new URL(window.location.href);
      here.searchParams.set("tab", tab);
      window.history.replaceState(window.history.state, "", here.toString());
    }
    window.scrollTo({ top: 0 });
    return;
  }
  window.location.assign(url.toString());
}

/** 남겨 둔 강조 칸(1분 안). 읽으면 지운다. */
export function takeFocus(): string | null {
  try {
    const raw = sessionStorage.getItem(FOCUS_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(FOCUS_KEY);
    const saved = JSON.parse(raw) as { focus?: string; at?: number };
    return saved.focus && Date.now() - (saved.at ?? 0) < 60_000 ? saved.focus : null;
  } catch {
    return null;
  }
}
