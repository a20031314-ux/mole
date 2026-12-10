/**
 * 웹 공개 페이지에서 "자리 잡기"로 들어온 카드(`/?card=<id>`) — 로그인·처음 이름 적기를 거쳐도 이어지게 잠깐 남긴다(30분).
 * 브라우저에서만 부른다.
 */
const KEY = "ideas:pendingCard";
const TTL = 30 * 60_000;

/** 주소의 card를 남긴다. 남아 있는(30분 안) 카드 id를 돌려준다. 주소에서 지우는 건 clearCardFromUrl(그린 뒤에). */
export function rememberCardFromUrl(now = Date.now()): string | null {
  try {
    const id = new URL(window.location.href).searchParams.get("card");
    if (id && /^[a-f0-9]{8,40}$/.test(id)) localStorage.setItem(KEY, JSON.stringify({ id, at: now }));
    return peek(now);
  } catch {
    return null;
  }
}

function peek(now: number): string | null {
  const raw = localStorage.getItem(KEY);
  if (!raw) return null;
  const pending = JSON.parse(raw) as { id?: string; at?: number };
  if (!pending.id || now - (pending.at ?? 0) > TTL) {
    localStorage.removeItem(KEY);
    return null;
  }
  return pending.id;
}

/** 남은 카드를 꺼내고 지운다(아이디어 탭이 열 때 한 번). */
export function takePendingCard(now = Date.now()): string | null {
  try {
    const id = peek(now);
    localStorage.removeItem(KEY);
    return id;
  } catch {
    return null;
  }
}

/** 주소에서 card를 지운다(새로 고침해도 다시 열리지 않게). 라우터가 뜬 뒤(effect에서) 부른다. */
export function clearCardFromUrl(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("card")) return;
  url.searchParams.delete("card");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}
