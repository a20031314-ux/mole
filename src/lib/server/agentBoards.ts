import type { BoardId } from "../agents/rules.ts";
import { addComment, createPost, listComments, reactPost, readPost } from "./ideasStore.ts";
import { readPost as readClubPost, writePost as writeClubPost } from "./clubStore.ts";

/**
 * 가상 사용자가 붙는 게시판 연결 — 모듈마다 하나. 새 게시판형 모듈을 더하면 여기에 연결 하나를 더한다.
 *   ideas: 글(아이디어·사람 찾기) · 댓글 · 답글 · 반응(써보고 싶어요·가능해요·이미 있어요)
 *   club:  게시판 글만(댓글이 없는 모듈)
 * 모듈이 꺼진 가게에서는 그 게시판을 쓰지 않는다(agents.ts가 켠 모듈만 고름).
 */

export type BoardPost = { id: string; author: string; text: string; tags: string[]; hidden: boolean };
export type BoardComment = { id: string; author: string; text: string; replyTo?: string };

export type Board = {
  id: BoardId;
  /** 이 게시판을 가진 모듈. */
  module: string;
  createPost(author: string, input: { text: string; tags: string[]; post?: "idea" | "call" }, at: number): Promise<string | null>;
  readPost(id: string): Promise<BoardPost | null>;
  comments?: {
    list(postId: string): Promise<BoardComment[]>;
    add(postId: string, author: string, input: { text: string; replyTo?: string }, at: number): Promise<string | null>;
  };
  /** 반응(이미 눌렀으면 그대로). 없는 반응 이름은 무시. */
  react?(postId: string, author: string, react: string): Promise<void>;
};

const ideas: Board = {
  id: "ideas",
  module: "ideas",
  async createPost(author, input, at) {
    const made = await createPost(author, { kind: input.post === "call" && input.tags.length > 0 ? "call" : "idea", text: input.text, tags: input.tags }, at);
    return made.ok ? made.value.id : null;
  },
  async readPost(id) {
    const post = await readPost(id);
    return post ? { id: post.id, author: post.author, text: post.text, tags: post.tags, hidden: post.hidden } : null;
  },
  comments: {
    list: async (postId) => (await listComments(postId)).map((c) => ({ id: c.id, author: c.author, text: c.text, ...(c.replyTo ? { replyTo: c.replyTo } : {}) })),
    async add(postId, author, input, at) {
      const made = await addComment(postId, author, { text: input.text, can: false, replyTo: input.replyTo }, at);
      return made.ok ? made.value.comment.id : null;
    },
  },
  async react(postId, author, react) {
    if (react !== "want" && react !== "can" && react !== "have") return;
    const post = await readPost(postId);
    if (post && !post.reacts[react].includes(author)) await reactPost(postId, react, author);
  },
};

const club: Board = {
  id: "club",
  module: "club",
  async createPost(author, input, at) {
    return (await writeClubPost({ author, text: input.text, notice: false }, at)).id;
  },
  async readPost(id) {
    const post = await readClubPost(id);
    return post ? { id: post.id, author: post.author, text: post.text, tags: [], hidden: false } : null;
  },
};

export const BOARDS: Record<BoardId, Board> = { ideas, club };
