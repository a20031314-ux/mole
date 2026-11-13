/** 동호회 규칙 — 앱·서버 공용. */

export type ClubJoinMode = "open" | "approval";

export function isJoinMode(value: unknown): value is ClubJoinMode {
  return value === "open" || value === "approval";
}

export const CLUB_POST_MAX = 1000;

/** 글 정리: 줄바꿈은 살리고(빈 줄은 하나까지), 줄마다 앞뒤 공백·제어 문자를 지운다. */
export function cleanPostText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, CLUB_POST_MAX);
}

export type ClubPost = { id: string; author: string; text: string; notice: boolean; at: number };

/** 화면으로 가는 글: 쓴 사람 이름·사진을 붙인 것. */
export type ClubPostView = ClubPost & { name: string; photo: string | null; mine: boolean };

export type ClubPerson = { id: string; name: string; photo: string | null; role: "owner" | "member"; joinedAt: number };

export type ClubHome = {
  role: "owner" | "member" | "pending" | "none";
  joinMode: ClubJoinMode;
  memberCount: number;
  notices: ClubPostView[];
  /** 회원·관리자에게만. */
  posts: ClubPostView[];
  /** 관리자에게만. */
  pending: ClubPerson[];
};
