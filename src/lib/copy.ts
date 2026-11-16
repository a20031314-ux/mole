/**
 * 글 복사 — 브라우저 클립보드(보안 주소·권한 필요) → 안 되면 옛 방식(숨은 칸 선택 후 복사) → 그래도 안 되면 false.
 * 앱 안 브라우저(데스크톱 앱 창·카톡 안 브라우저 등)는 클립보드 권한이 막혀 있는 경우가 많다.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
