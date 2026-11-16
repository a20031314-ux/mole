"use client";

import { useState, type ReactNode } from "react";
import { copyText } from "@/lib/copy";
import type { TenantBrand } from "@community/core/server/tenantStore.ts";
import type { Ban } from "@community/core/server/banStore.ts";
import type { PersonRow, ReportView } from "@/lib/server/manage";
import { Button, Field, inputClass } from "../ui";

/** 운영자(/ops)·가게 관리자(/admin) 화면이 같이 쓰는 조각. */

const COLOR_TOKENS = ["night", "surface", "line", "ink", "muted", "marigold", "rose"] as const;

/** 정하지 않은 색은 지금 화면의 기본값(brand.css)을 보여 준다. */
function baseColor(token: string): string {
  if (typeof document === "undefined") return "#000000";
  const value = getComputedStyle(document.documentElement).getPropertyValue(`--${token}`).trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000";
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-line p-4">
      <h2 className="font-serif text-[20px]">{title}</h2>
      {children}
    </section>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          aria-selected={tab.id === value}
          onClick={() => onChange(tab.id)}
          className={`shrink-0 whitespace-nowrap rounded-full border px-4 py-1.5 text-[14px] ${tab.id === value ? "border-marigold text-marigold" : "border-line text-muted"}`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** 브랜드 고치기: 이름·설명·첫 화면 문구(줄마다)·상단 막대 색·색 토큰. 비운 칸은 앱 기본값. */
export function BrandForm({ brand, busy, onSave }: { brand: TenantBrand; busy: boolean; onSave: (brand: TenantBrand) => void }) {
  const [name, setName] = useState(brand.name ?? "");
  const [description, setDescription] = useState(brand.description ?? "");
  const [headline, setHeadline] = useState((brand.headline ?? []).join("\n"));
  const [themeColor, setThemeColor] = useState(brand.themeColor ?? "");
  const [colors, setColors] = useState<Record<string, string>>(brand.colors ?? {});

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({
          name,
          description,
          headline: headline.split("\n").map((line) => line.trim()).filter(Boolean),
          themeColor: themeColor || undefined,
          colors,
        });
      }}
    >
      <Field label="이름">
        <input className={inputClass} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="설명">
        <input className={inputClass} value={description} maxLength={160} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label="첫 화면 문구">
        <textarea className={`${inputClass} min-h-24`} value={headline} onChange={(e) => setHeadline(e.target.value)} />
      </Field>
      <Field label="상단 막대 색">
        <input className={inputClass} value={themeColor} placeholder="#1c1622" onChange={(e) => setThemeColor(e.target.value.trim())} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        {COLOR_TOKENS.map((token) => (
          <label key={token} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-[14px]">
            <span className="text-muted">{token}</span>
            <span className="flex items-center gap-2">
              <input
                type="color"
                aria-label={token}
                value={colors[token] ?? baseColor(token)}
                onChange={(e) => setColors({ ...colors, [token]: e.target.value })}
                className="h-7 w-9 cursor-pointer bg-transparent"
              />
              {colors[token] && (
                <button
                  type="button"
                  aria-label={`${token} 기본값`}
                  className="text-muted"
                  onClick={() => {
                    const next = { ...colors };
                    delete next[token];
                    setColors(next);
                  }}
                >
                  ×
                </button>
              )}
            </span>
          </label>
        ))}
      </div>
      <Button className="w-full" disabled={busy}>
        저장
      </Button>
    </form>
  );
}

/** 이미지 파일 → 가운데를 정사각형으로 잘라 512×512 PNG data URL(서버 제한 TENANT_ICON_MAX_CHARS 안으로). */
async function squareIcon(file: File, size = 512): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("ICON_READ_FAILED");
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  const png = canvas.toDataURL("image/png");
  // 사진처럼 무거운 이미지는 PNG가 너무 커서 JPEG로.
  return png.length <= 190_000 ? png : canvas.toDataURL("image/jpeg", 0.85);
}

/** 홈 화면 아이콘 올리기·지우기 + 설치 안내 주소(네이버 플레이스·카톡·QR에 거는 주소) 복사. */
export function InstallForm({
  iconSrc,
  hasIcon,
  installUrl,
  busy,
  onIcon,
}: {
  iconSrc: string;
  hasIcon: boolean;
  installUrl: string;
  busy: boolean;
  onIcon: (icon: string | null) => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- 가게마다 바뀌는 아이콘(서버가 만든 이미지) */}
        <img src={iconSrc} alt="" width={64} height={64} className="rounded-[16px] border border-line" />
        <label className={`cursor-pointer rounded-full border border-line px-4 py-2 text-[14px] ${busy ? "pointer-events-none opacity-40" : ""}`}>
          아이콘 올리기
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onIcon(await squareIcon(file));
            }}
          />
        </label>
        {hasIcon && (
          <button type="button" className="text-[14px] text-muted" disabled={busy} onClick={() => onIcon(null)}>
            기본 아이콘으로
          </button>
        )}
      </div>
      <Field label="설치 주소">
        <div className="flex gap-2">
          <input className={inputClass} value={installUrl} readOnly onFocus={(e) => e.target.select()} />
          <Button
            type="button"
            tone="quiet"
            onClick={async () => {
              await copyText(installUrl);
              setCopied(true);
            }}
          >
            {copied ? "복사됨" : "복사"}
          </Button>
        </div>
      </Field>
    </div>
  );
}

const when = (ms: number) => new Date(ms).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" });
const banLabel = (ban: Ban) => (ban.until === null ? "정지(무기한)" : `정지 ~${when(ban.until)}`);

export type MemberRow = PersonRow & { lastSeen: number };

/** 회원 목록 + 정지·풀기. scope: 운영자는 서비스 전체 정지, 가게 관리자는 이 가게 정지. */
export function MemberList({
  members,
  scope,
  busy,
  onSuspend,
  onLift,
  owners = [],
  readOnly = false,
}: {
  /** 정지 버튼을 보이지 않을 계정(가게 관리자). */
  owners?: string[];
  /** 정지 권한이 없는 역할(강사·코치) — 목록만. */
  readOnly?: boolean;
  members: MemberRow[];
  scope: "service" | "tenant";
  busy: boolean;
  onSuspend: (id: string, days: string) => void;
  onLift: (id: string) => void;
}) {
  if (members.length === 0) return <p className="text-[14px] text-muted">아직 없어요</p>;
  return (
    <ul className="divide-y divide-line">
      {members.map((member) => {
        const ban = scope === "service" ? member.ban : member.tenantBan;
        const other = scope === "service" ? member.tenantBan : member.ban;
        return (
          <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-[15px]">{member.nickname || member.username || member.id}</p>
              <p className="truncate text-[12px] text-muted">
                {member.username ? `@${member.username} · ` : ""}
                {when(member.lastSeen)}
                {ban ? ` · ${banLabel(ban)}` : ""}
                {other ? ` · ${scope === "service" ? "가게 " : "운영자 "}${banLabel(other)}` : ""}
              </p>
            </div>
            {owners.includes(member.id) ? (
              <span className="text-[13px] text-muted">관리자</span>
            ) : readOnly ? null : ban ? (
              <Button tone="quiet" className="h-9 text-[13px]" disabled={busy} onClick={() => onLift(member.id)}>
                풀기
              </Button>
            ) : (
              <SuspendPicker busy={busy} onPick={(days) => onSuspend(member.id, days)} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function SuspendPicker({ busy, onPick }: { busy: boolean; onPick: (days: string) => void }) {
  const [days, setDays] = useState("7");
  return (
    <span className="flex items-center gap-2">
      <select aria-label="기간" className="h-9 rounded-full border border-line bg-surface px-3 text-[13px]" value={days} onChange={(e) => setDays(e.target.value)}>
        <option value="1">1일</option>
        <option value="7">7일</option>
        <option value="30">30일</option>
        <option value="forever">무기한</option>
      </select>
      <Button tone="danger" className="h-9 text-[13px]" disabled={busy} onClick={() => onPick(days)}>
        정지
      </Button>
    </span>
  );
}

export function ReportList({ reports }: { reports: ReportView[] }) {
  if (reports.length === 0) return <p className="text-[14px] text-muted">아직 없어요</p>;
  return (
    <ul className="space-y-3">
      {reports.map((report, index) => (
        <li key={`${report.at}-${index}`} className="rounded-xl border border-line p-3 text-[14px]">
          <p>
            <span className="text-muted">{report.reporterName}</span> → <span className="text-ink">{report.targetName}</span>
          </p>
          <p className="text-[12px] text-muted">
            {new Date(report.at).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })} · {report.reason}
          </p>
          {report.lines.length > 0 && (
            <ul className="mt-2 space-y-1 border-l border-line pl-3 text-[13px] text-muted">
              {report.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

// ── 사용량·결제 ─────────────────────────────────────

export type UsageMonth = { month: string; counts: Record<string, number>; activeMembers: number };

const USAGE_LABELS: Record<string, string> = {
  dm: "1:1 메시지",
  group: "모임 대화",
  meet: "모임 개설",
  apply: "모임 신청",
  like: "좋아요",
  match: "매칭",
  post: "게시글",
  report: "신고",
};

export function UsageTable({ usage }: { usage: UsageMonth[] }) {
  const fields = [...new Set(usage.flatMap((m) => Object.keys(m.counts)))].sort(
    (a, b) => Object.keys(USAGE_LABELS).indexOf(a) - Object.keys(USAGE_LABELS).indexOf(b),
  );
  return (
    <table className="w-full text-[14px]">
      <thead className="text-[12px] text-muted">
        <tr>
          <th className="py-1.5 text-left font-normal" />
          {usage.map((m) => (
            <th key={m.month} className="py-1.5 text-right font-normal">
              {m.month}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        <tr>
          <td className="py-1.5 text-muted">활동 회원</td>
          {usage.map((m) => (
            <td key={m.month} className="py-1.5 text-right tabular-nums">
              {m.activeMembers.toLocaleString("ko-KR")}
            </td>
          ))}
        </tr>
        {fields.map((field) => (
          <tr key={field}>
            <td className="py-1.5 text-muted">{USAGE_LABELS[field] ?? field}</td>
            {usage.map((m) => (
              <td key={m.month} className="py-1.5 text-right tabular-nums">
                {(m.counts[field] ?? 0).toLocaleString("ko-KR")}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export type PublicBilling = {
  monthlyPrice: number;
  status: "none" | "active" | "past_due" | "canceled";
  hasCard: boolean;
  cardLabel: string | null;
  nextChargeAt: number | null;
  failures: number;
  payments: { id: string; at: number; amount: number; ok: boolean; message?: string }[];
};

const STATUS_LABEL: Record<PublicBilling["status"], string> = {
  none: "카드 등록 전",
  active: "이용 중",
  past_due: "결제 실패",
  canceled: "해지됨",
};

const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
const day = (ms: number) => new Date(ms).toLocaleDateString("ko-KR");

export function BillingSummary({ billing }: { billing: PublicBilling }) {
  return (
    <div className="space-y-3 text-[14px]">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-muted">월 요금</dt>
        <dd>{billing.monthlyPrice > 0 ? won(billing.monthlyPrice) : "없음"}</dd>
        <dt className="text-muted">상태</dt>
        <dd className={billing.status === "past_due" ? "text-rose" : ""}>{STATUS_LABEL[billing.status]}</dd>
        <dt className="text-muted">카드</dt>
        <dd>{billing.hasCard ? (billing.cardLabel ?? "등록됨") : "없음"}</dd>
        <dt className="text-muted">다음 결제</dt>
        <dd>{billing.nextChargeAt ? day(billing.nextChargeAt) : "—"}</dd>
      </dl>
      {billing.payments.length > 0 && (
        <ul className="divide-y divide-line">
          {billing.payments.map((payment) => (
            <li key={payment.id} className="flex justify-between gap-3 py-1.5">
              <span className="text-muted">{day(payment.at)}</span>
              <span className={payment.ok ? "" : "text-rose"}>
                {won(payment.amount)} {payment.ok ? "" : `· ${payment.message ?? "실패"}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export type PushPanel = {
  ready: boolean;
  perDay: number;
  log: { at: number; title: string; body: string; sent: number; accounts: number }[];
};

/** 알림 보내기 — 이 가게에서 알림을 켠 회원에게. 서버 키가 없으면 보내기 칸 대신 상태만. */
export function PushForm({
  panel,
  busy,
  result,
  onSend,
}: {
  panel: PushPanel;
  busy: boolean;
  result: { accounts: number; sent: number } | null;
  onSend: (title: string, body: string) => Promise<boolean>;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  if (!panel.ready) return <p className="text-[14px] text-muted">알림 준비 중</p>;
  return (
    <div className="space-y-4">
      <Field label="제목">
        <input className={inputClass} value={title} maxLength={60} placeholder="가게 이름" onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="내용">
        <textarea className={`${inputClass} min-h-24`} value={body} maxLength={200} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <div className="flex items-center gap-3">
        <Button
          type="button"
          disabled={busy || !body.trim()}
          onClick={async () => {
            if (await onSend(title, body)) setBody("");
          }}
        >
          보내기
        </Button>
        {result && <span className="text-[14px] text-muted">{result.accounts}명 · 기기 {result.sent}대에 보냄</span>}
        <span className="ml-auto text-[13px] text-muted">하루 {panel.perDay}번</span>
      </div>
      {panel.log.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {panel.log.map((row) => (
            <li key={row.at} className="space-y-0.5 py-3 text-[14px]">
              <div className="flex justify-between gap-3">
                <span className="truncate">{row.title}</span>
                <span className="shrink-0 text-muted">{when(row.at)} · {row.accounts}명</span>
              </div>
              <p className="text-muted">{row.body}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export type StaffView = { id: string; role: "manager" | "staff"; at: number; nickname: string; username: string | null };

const STAFF_ROLES: { id: StaffView["role"]; label: string }[] = [
  { id: "manager", label: "매니저" },
  { id: "staff", label: "강사·코치" },
];

/** 직원 정하기(관리자만): 아이디·이메일 → 매니저 / 강사·코치. 목록에서 역할 바꾸기·빼기. */
export function StaffForm({
  staff,
  busy,
  onSet,
  onRemove,
}: {
  staff: StaffView[];
  busy: boolean;
  onSet: (target: string, role: StaffView["role"]) => Promise<boolean>;
  onRemove: (target: string) => void;
}) {
  const [target, setTarget] = useState("");
  const [role, setRole] = useState<StaffView["role"]>("staff");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="아이디 또는 이메일">
          <input className={inputClass} value={target} onChange={(e) => setTarget(e.target.value)} />
        </Field>
        <select aria-label="역할" className="rounded-xl border border-line bg-surface px-4 py-3 text-[15px] text-ink" value={role} onChange={(e) => setRole(e.target.value as StaffView["role"])}>
          {STAFF_ROLES.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
        <Button
          disabled={busy || !target.trim()}
          onClick={async () => {
            if (await onSet(target.trim(), role)) setTarget("");
          }}
        >
          더하기
        </Button>
      </div>
      {staff.length === 0 ? (
        <p className="text-[14px] text-muted">직원 없음</p>
      ) : (
        <ul className="divide-y divide-line">
          {staff.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-[15px]">{row.nickname || row.username || row.id}</p>
                {row.username && <p className="truncate text-[12px] text-muted">@{row.username}</p>}
              </div>
              <span className="flex items-center gap-2">
                <select
                  aria-label="역할"
                  className="h-9 rounded-full border border-line bg-surface px-3 text-[13px]"
                  value={row.role}
                  disabled={busy}
                  onChange={(e) => void onSet(row.id, e.target.value as StaffView["role"])}
                >
                  {STAFF_ROLES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <button className="text-[13px] text-muted hover:text-rose" disabled={busy} onClick={() => onRemove(row.id)}>
                  빼기
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
