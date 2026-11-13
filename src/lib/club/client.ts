import { postAction } from "@community/core/api.ts";
import type { ClubHome, ClubJoinMode, ClubPerson, ClubPostView } from "./rules";

/** 앱 → /api/club. 서버 동작 설명은 app/api/club/route.ts 머리 주석. */
export const clubApi = {
  home: () => postAction<ClubHome>("/api/club", { action: "home" }),
  join: () => postAction<{ role: ClubHome["role"] }>("/api/club", { action: "join" }),
  leave: () => postAction<{ role: ClubHome["role"] }>("/api/club", { action: "leave" }),
  post: (text: string, notice: boolean) => postAction<{ post: ClubPostView }>("/api/club", { action: "post", text, notice }),
  remove: (id: string) => postAction<{ ok: true }>("/api/club", { action: "remove", id }),
  members: () => postAction<{ members: ClubPerson[] }>("/api/club", { action: "members" }),
  decide: (action: "approve" | "reject" | "kick", target: string) => postAction<{ ok: true }>("/api/club", { action, target }),
  mode: (joinMode: ClubJoinMode) => postAction<{ joinMode: ClubJoinMode }>("/api/club", { action: "mode", joinMode }),
};
