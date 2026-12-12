"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { rowChips, totalsChips, type RecordTotals } from "@/lib/ideas/portfolio";
import { profileApi, publicProfileUrl, type ContactView, type PortfolioHead, type PortfolioMoles, type PortfolioRecord, type VisitView } from "@/lib/ideas/profileClient";
import { wonLabel } from "@/lib/ideas/mole";
import { MoleAmount, MoleHistorySheet } from "../MolePane";
import { Button, Chip, ErrorLine, Field, Sheet, inputClass } from "../../ui";

/**
 * 프로필 포트폴리오 조각 — 이력(기록에서 센 것, 고칠 수 없음 — mole(기여 지분) 합계 한 줄 + 프로젝트마다 🐾 칩, 금액은 주인만) · 공유(주소 이름·웹 공개·QR·명함 카드) · 연락하기 · 방문/받은 연락.
 * 규칙 lib/ideas/portfolio.ts, API app/api/ideas/profile.
 */

const STATUS: Record<string, string> = { forming: "모집 중", started: "진행 중", archived: "보관" };

const ago = (at: number) => {
  const m = Math.floor((Date.now() - at) / 60_000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}시간 전` : `${Math.floor(h / 24)}일 전`;
};

export function RecordList({
  record,
  moles,
  account,
  own,
  onOpen,
}: {
  record: PortfolioRecord;
  moles: PortfolioMoles | null;
  account: string;
  own: boolean;
  onOpen: (cardId: string) => void;
}) {
  const chips = totalsChips(record.totals);
  const [history, setHistory] = useState<{ card: string; title: string } | null>(null);
  const others = moles?.others ?? [];
  if (record.rows.length === 0 && others.length === 0) return null;
  return (
    <section aria-label="이력" className="space-y-3 px-4 pb-4">
      {moles && (moles.score > 0 || moles.total > 0) && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-[15px]">
          {moles.score > 0 && (
            <span>
              <span className="text-muted">기여 점수</span> <b className="font-semibold">{moles.score.toLocaleString("ko-KR")}</b>
            </span>
          )}
          {moles.total > 0 && (
            <span>
              <b className="font-semibold"><MoleAmount n={moles.total} /></b> <span className="text-muted">· {moles.projects}개 프로젝트</span>
            </span>
          )}
        </p>
      )}
      {chips.length > 0 && (
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          {chips.map((c) => (
            <span key={c.label} className="text-[13px] text-muted">
              {c.label} <b className="text-[15px] font-semibold text-ink">{c.n}</b>
            </span>
          ))}
        </p>
      )}
      <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
        {record.rows.map((r) => (
          <li key={r.id}>
            <div className="flex w-full items-center gap-3 px-4 py-3">
              <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => onOpen(r.id)}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px]">{r.title}</span>
                  <span className="block truncate text-[12px] text-muted">{[r.made ? "만듦" : "", r.role, STATUS[r.status], ...rowChips(r)].filter(Boolean).join(" · ")}</span>
                </span>
                {r.demo && <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[12px]">데모</span>}
                {r.structure && <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[12px]">구조도</span>}
              </button>
              {moles?.cards[r.id] && (
                <button className="shrink-0 text-right" onClick={() => setHistory({ card: r.id, title: r.title })}>
                  <span className="block rounded-full border border-line px-2.5 py-0.5 text-[12px] font-semibold"><MoleAmount n={moles.cards[r.id].units} /></span>
                  {moles.cards[r.id].unitCredits > 0 && <span className="block pt-0.5 text-[11px] text-muted">1 mole {moles.cards[r.id].unitCredits.toLocaleString("ko-KR")} 크레딧</span>}
                  {own && moles.cards[r.id].lastMonth && (
                    <span className="block text-[11px] text-muted">
                      {moles.cards[r.id].lastMonth} {wonLabel(moles.cards[r.id].lastWon)}
                    </span>
                  )}
                </button>
              )}
            </div>
          </li>
        ))}
        {others.map((o) => (
          <li key={o.id}>
            <button className="flex w-full items-center gap-3 px-4 py-3 text-left" onClick={() => setHistory({ card: o.id, title: o.title })}>
              <span className="min-w-0 flex-1 truncate text-[15px]">{o.title}</span>
              <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[12px] font-semibold">
                <MoleAmount n={moles!.cards[o.id]?.units ?? 0} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {history && <MoleHistorySheet cardId={history.card} account={account} title={history.title} mine={own} onClose={() => setHistory(null)} />}
    </section>
  );
}

// ── 공유 ──

const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** 명함 카드 그림(1200×675 PNG): 이름 · 기술 태그 · 이력 숫자 · 주소 · QR. 앱 색 토큰으로. */
async function drawCard(head: PortfolioHead, totals: RecordTotals | null, url: string): Promise<string> {
  const W = 1200;
  const H = 675;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d")!;
  const night = cssVar("--night", "#000");
  const surface = cssVar("--surface", "#111");
  const line = cssVar("--line", "#2b2b2b");
  const ink = cssVar("--ink", "#ededed");
  const muted = cssVar("--muted", "#8c8c8c");
  const accent = cssVar("--marigold", "#fff");
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  g.fillStyle = night;
  g.fillRect(0, 0, W, H);
  g.fillStyle = surface;
  g.strokeStyle = line;
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(40, 40, W - 80, H - 80, 32);
  g.fill();
  g.stroke();
  // 첫 글자 동그라미 + 이름
  g.fillStyle = night;
  g.beginPath();
  g.arc(150, 160, 56, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = ink;
  g.textBaseline = "middle";
  g.textAlign = "center";
  g.font = `600 52px ${font}`;
  g.fillText(head.name.slice(0, 1), 150, 162);
  g.textAlign = "left";
  g.font = `600 64px ${font}`;
  g.fillText(head.name.slice(0, 16), 236, 150);
  g.fillStyle = muted;
  g.font = `400 28px ${font}`;
  g.fillText(
    head.skills
      .slice(0, 5)
      .map((t) => `#${t}`)
      .join("  "),
    238,
    212,
  );
  // 이력 숫자
  const chips = totals ? totalsChips(totals).slice(0, 4) : [];
  chips.forEach((c, i) => {
    const x = 96 + i * 190;
    g.fillStyle = ink;
    g.font = `600 64px ${font}`;
    g.fillText(String(c.n), x, 360);
    g.fillStyle = muted;
    g.font = `400 26px ${font}`;
    g.fillText(c.label, x, 416);
  });
  // 주소
  g.fillStyle = accent;
  g.font = `600 32px ${font}`;
  g.fillText(url.replace(/^https?:\/\//, "").replace(/\?.*$/, ""), 96, 556);
  // QR
  const qr = new Image();
  qr.src = await QRCode.toDataURL(url, { width: 220, margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
  await qr.decode();
  g.drawImage(qr, W - 96 - 220, H - 96 - 220, 220, 220);
  return canvas.toDataURL("image/png");
}

export function ShareSheet({ head, totals, onClose, onChanged }: { head: PortfolioHead; totals: RecordTotals | null; onClose: () => void; onChanged: (head: PortfolioHead) => void }) {
  const [handle, setHandle] = useState(head.handle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [qr, setQr] = useState("");
  const [card, setCard] = useState("");
  const [copied, setCopied] = useState(false);
  const url = head.handle ? publicProfileUrl(head.handle) : "";

  useEffect(() => {
    if (!url) return;
    let alive = true;
    void QRCode.toDataURL(url, { width: 480, margin: 2, errorCorrectionLevel: "M" }).then((src) => alive && setQr(src));
    void drawCard(head, totals, url).then((src) => alive && setCard(src));
    return () => {
      alive = false;
    };
  }, [url, head, totals]);

  async function save(next: { handle?: string; web?: boolean; contact?: boolean }) {
    setBusy(true);
    setError(null);
    try {
      const { settings } = await profileApi.settings(next);
      onChanged({ ...head, ...settings });
      setHandle(settings.handle);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    if (!card) return;
    const blob = await (await fetch(card)).blob();
    const file = new File([blob], `${head.handle || "profile"}.png`, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], url }).catch(() => {});
      return;
    }
    const a = document.createElement("a");
    a.href = card;
    a.download = file.name;
    a.click();
  }

  return (
    <Sheet open onClose={onClose}>
      <h3 className="mb-4 font-serif text-[20px]">공유</h3>
      <div className="space-y-4">
        <Field label="주소 이름">
          <div className="flex gap-2">
            <input className={inputClass} value={handle} maxLength={21} placeholder="minji" aria-label="주소 이름" onChange={(e) => setHandle(e.target.value.toLowerCase())} />
            <Button tone="quiet" className="shrink-0" disabled={busy || handle === head.handle} onClick={() => save({ handle })}>
              저장
            </Button>
          </div>
        </Field>
        <div className="flex flex-wrap gap-2">
          <Chip on={head.web} onClick={() => head.handle && save({ web: !head.web })}>
            웹 공개
          </Chip>
          <Chip on={head.contact} onClick={() => save({ contact: !head.contact })}>
            연락 받기
          </Chip>
        </div>
        <ErrorLine error={error} />
        {url && (
          <>
            <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-3">
              <span className="min-w-0 flex-1 truncate text-[14px]">{url}</span>
              <button
                className="shrink-0 text-[14px] text-marigold"
                onClick={() => {
                  void navigator.clipboard?.writeText(url).then(() => setCopied(true));
                }}
              >
                {copied ? "복사됨" : "복사"}
              </button>
            </div>
            <div className="flex items-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {qr && <img src={qr} alt="QR" className="h-32 w-32 shrink-0 rounded-xl bg-white" />}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {card && <img src={card} alt="명함 카드" className="min-w-0 flex-1 rounded-xl border border-line" />}
            </div>
            <Button className="w-full" disabled={!card} onClick={share}>
              명함 카드 저장
            </Button>
          </>
        )}
      </div>
    </Sheet>
  );
}

// ── 연락하기 ──

export function ContactSheet({ account, name, onClose }: { account: string; name: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const [reach, setReach] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function send() {
    setBusy(true);
    setError(null);
    try {
      await profileApi.contact(account, text, reach);
      setSent(true);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open onClose={onClose}>
      <h3 className="mb-4 font-serif text-[20px]">{name}님에게 연락하기</h3>
      {sent ? (
        <p className="py-6 text-center text-[15px]">보냈어요</p>
      ) : (
        <div className="space-y-3">
          <textarea className={`${inputClass} min-h-32`} value={text} maxLength={500} aria-label="내용" onChange={(e) => setText(e.target.value)} />
          <input className={inputClass} value={reach} maxLength={80} placeholder="이메일 · 전화" aria-label="받을 연락처" onChange={(e) => setReach(e.target.value)} />
          <ErrorLine error={error} />
          <Button className="w-full" disabled={busy || !text.trim()} onClick={send}>
            보내기
          </Button>
        </div>
      )}
    </Sheet>
  );
}

// ── 방문 · 받은 연락(주인만) ──

export function InboxSheet({ onClose, onOpenProfile }: { onClose: () => void; onOpenProfile: (account: string) => void }) {
  const [tab, setTab] = useState<"visits" | "contacts">("contacts");
  const [data, setData] = useState<{ visits: VisitView[]; web7: number; contacts: ContactView[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let alive = true;
    profileApi.mine().then(
      (r) => alive && setData(r),
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Sheet open onClose={onClose}>
      <div className="mb-4 flex gap-2">
        <Chip on={tab === "contacts"} onClick={() => setTab("contacts")}>
          받은 연락 {data?.contacts.length ?? ""}
        </Chip>
        <Chip on={tab === "visits"} onClick={() => setTab("visits")}>
          방문 {data?.visits.length ?? ""}
        </Chip>
      </div>
      <ErrorLine error={error} />
      {data && tab === "visits" && (
        <div className="space-y-2">
          {data.web7 > 0 && <p className="text-[13px] text-muted">웹 7일 {data.web7}</p>}
          {data.visits.length === 0 && <p className="py-6 text-center text-[14px] text-muted">없음</p>}
          <ul className="divide-y divide-line">
            {data.visits.map((v) => (
              <li key={`${v.id}-${v.at}`}>
                <button className="flex w-full items-center justify-between py-3 text-left" onClick={() => onOpenProfile(v.id)}>
                  <span className="text-[15px]">{v.name}</span>
                  <span className="text-[12px] text-muted">{ago(v.at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data && tab === "contacts" && (
        <ul className="space-y-3">
          {data.contacts.length === 0 && <li className="py-6 text-center text-[14px] text-muted">없음</li>}
          {data.contacts.map((c) => (
            <li key={c.id} className="rounded-2xl border border-line bg-surface p-4">
              <div className="mb-1.5 flex items-center justify-between">
                <button className="text-[15px] font-semibold" onClick={() => onOpenProfile(c.from)}>
                  {c.name}
                </button>
                <span className="text-[12px] text-muted">{ago(c.at)}</span>
              </div>
              <p className="whitespace-pre-wrap text-[14px]">{c.text}</p>
              {c.reach && <p className="mt-2 select-all text-[13px] text-marigold">{c.reach}</p>}
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
