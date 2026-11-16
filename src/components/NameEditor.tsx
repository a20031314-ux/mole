"use client";

import { useState } from "react";
import { saveProfile as saveAccountProfile } from "@community/core/account/client.ts";
import type { PublicAccount } from "@community/core/account/shared.ts";
import { Button, ErrorLine, Field, inputClass } from "./ui";

/**
 * 이름만 받는 프로필(데이팅·모임이 꺼진 가게 — 학원·체대입시·헬스장·동호회 등).
 * 닉네임·소개는 원본 계정(account/profile)에 저장. 성별·나이·지역·사진은 묻지 않는다.
 */
export function NameEditor({ account, first }: { account: PublicAccount; first?: boolean }) {
  const [nickname, setNickname] = useState(account.profile.nickname);
  const [bio, setBio] = useState(account.profile.bio);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const changed = nickname.trim() !== account.profile.nickname || bio.trim() !== account.profile.bio;

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await saveAccountProfile({ nickname: nickname.trim(), bio: bio.trim() });
      setSaved(true);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Field label="이름">
        <input className={inputClass} value={nickname} maxLength={20} autoComplete="nickname" onChange={(e) => setNickname(e.target.value)} />
      </Field>
      {!first && (
        <Field label="소개">
          <textarea className={`${inputClass} min-h-24 resize-none`} value={bio} maxLength={200} onChange={(e) => setBio(e.target.value)} />
        </Field>
      )}
      <ErrorLine error={error} />
      <div className="flex items-center justify-end gap-3">
        {saved && !first && <span className="text-[14px] text-muted">저장함</span>}
        <Button className={first ? "w-full" : "h-10"} disabled={busy || !nickname.trim() || (!first && !changed)} onClick={() => void save()}>
          {first ? "시작" : "저장"}
        </Button>
      </div>
    </div>
  );
}
