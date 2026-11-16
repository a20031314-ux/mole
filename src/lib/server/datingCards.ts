import { readAccounts, type AccountRecord } from "@community/core/server/accountStore.ts";
import { readDatingProfiles } from "./datingStore.ts";
import { yearAge, type DatingCard, type DatingProfile } from "../dating/rules.ts";

/**
 * 계정(원본 accountStore) + 데이팅 프로필을 화면에 보낼 카드로 합친다.
 * 지운 계정·프로필 없는 사람은 빠진다. 아이디·이메일·출생 연도 원값은 내보내지 않는다.
 */
export async function cardsFor(ids: string[], now: number = Date.now()): Promise<DatingCard[]> {
  if (!ids.length) return [];
  const [accounts, profiles] = await Promise.all([readAccounts(ids), readDatingProfiles(ids)]);
  const out: DatingCard[] = [];
  ids.forEach((id, i) => {
    const card = toCard(accounts[i], profiles[i], now);
    if (card) out.push(card);
  });
  return out;
}

/**
 * 이름·사진만(동호회 회원·글쓴이). 이름만 받는 가게는 데이팅 프로필이 없으니 사진 없이도 남긴다. 지운 계정만 빠진다.
 */
export async function personCards(ids: string[]): Promise<{ id: string; nickname: string; photos: string[] }[]> {
  if (!ids.length) return [];
  const [accounts, profiles] = await Promise.all([readAccounts(ids), readDatingProfiles(ids)]);
  return ids.flatMap((id, i) => {
    const account = accounts[i];
    if (!account) return [];
    return [{ id: account.id, nickname: account.profile.nickname || account.username || "", photos: profiles[i]?.photos ?? [] }];
  });
}

export function toCard(account: AccountRecord | null, profile: DatingProfile | null, now: number = Date.now()): DatingCard | null {
  if (!account || !profile) return null;
  return {
    id: account.id,
    nickname: account.profile.nickname || account.username || "",
    age: yearAge(profile.birthYear, now),
    region: profile.region,
    bio: account.profile.bio,
    photos: profile.photos,
  };
}

export { adultVerifyRequired, isVerifiedAdult } from "@community/core/server/adult.ts";
