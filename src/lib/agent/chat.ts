/**
 * 에이전트 채팅 — 프로젝트 방에서 "연결 → 채팅"만으로 Claude Code에게 일을 시킨다. 순수 함수만(서버·화면 공용).
 *
 * 흐름: 연결(Claude 키 하나, 저장소는 mole이 대신 만들어 맡거나 내 GitHub 저장소) → 서버가 격리된 작업 공간
 * (Vercel Sandbox, 이름 붙은 지속 샌드박스)에 저장소를 받고 Claude Code를 띄움 → 채팅 한 줄 = Claude Code 한 차례
 * (`claude -p … --output-format stream-json`, 두 번째부터 `--continue`) → 차례가 끝나면 작업 브랜치에 커밋·푸시 → PR.
 *
 * 여기 있는 것: Claude Code stream-json 줄 → 채팅 줄, 키 종류, 저장소·브랜치·샌드박스 이름, 차례 스크립트.
 */

export type AgentItemKind = "user" | "text" | "tool" | "done" | "error";
export type AgentItem = { id: string; kind: AgentItemKind; text: string; at: number };

/** Claude 키 종류 — API 키(콘솔) 또는 구독 토큰(`claude setup-token`). 그 밖은 받지 않는다. */
export type ClaudeKeyKind = "api" | "oauth";
export function claudeKeyKind(token: string): ClaudeKeyKind | null {
  const t = token.trim();
  if (/^sk-ant-api\d{2}-[A-Za-z0-9_-]{20,}$/.test(t)) return "api";
  if (/^sk-ant-oat\d{2}-[A-Za-z0-9_-]{20,}$/.test(t)) return "oauth";
  return null;
}

/** 화면에 보일 키 꼬리(앞 10자 … 끝 4자). */
export function maskKey(token: string): string {
  const t = token.trim();
  return t.length > 16 ? `${t.slice(0, 10)}…${t.slice(-4)}` : "…";
}

/** GitHub 토큰 형식(클래식 ghp_ · 세분 github_pat_ · 앱 ghs_). */
export function githubTokenOk(token: string): boolean {
  return /^(ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|gho_[A-Za-z0-9]{30,})$/.test(token.trim());
}

export function repoOk(repo: string): boolean {
  return /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo) && !repo.endsWith(".git");
}

/** mole이 맡는 새 저장소 이름: 카드 이름에서 영문·숫자만, 없으면 project, 뒤에 카드 id 앞 6자. */
export function hostedRepoName(title: string, cardId: string): string {
  const base = title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  const tail = cardId.replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toLowerCase();
  return `${base || "project"}-${tail || "x"}`;
}

/** 사람마다 작업 브랜치 하나(한 카드 안에서). */
export function workBranch(accountHash: string): string {
  return `mole/agent-${accountHash.slice(0, 6)}`;
}

/** 샌드박스 이름(가게·카드·사람마다 하나, 다시 열면 같은 공간이 이어짐). */
export function sandboxName(hash: string): string {
  return `mole-${hash.slice(0, 24)}`;
}

/* ── Claude Code stream-json → 채팅 줄 ─────────────────── */

type Block = { type?: string; text?: string; name?: string; input?: Record<string, unknown> };
type StreamLine = {
  type?: string;
  subtype?: string;
  message?: { content?: Block[] | string };
  result?: string;
  is_error?: boolean;
  total_cost_usd?: number;
  num_turns?: number;
  code?: number;
  ok?: boolean;
  branch?: string;
  text?: string;
};

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const pathOf = (input: Record<string, unknown>) => String(input.file_path ?? input.path ?? input.notebook_path ?? "").replace(/^\/vercel\/sandbox\/repo\//, "");

/** 도구 부름 한 줄(무엇을 했나만). */
export function toolLine(name: string, input: Record<string, unknown> = {}): string {
  switch (name) {
    case "Read":
      return `읽기 ${pathOf(input)}`;
    case "Write":
      return `새 파일 ${pathOf(input)}`;
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return `고침 ${pathOf(input)}`;
    case "Bash":
      return `$ ${short(String(input.command ?? "").split("\n")[0], 80)}`;
    case "Glob":
    case "Grep":
      return `찾기 ${short(String(input.pattern ?? ""), 60)}`;
    case "WebFetch":
    case "WebSearch":
      return `웹 ${short(String(input.url ?? input.query ?? ""), 60)}`;
    case "TodoWrite":
      return "할 일 정리";
    case "Task":
    case "Agent":
      return `도우미 ${short(String(input.description ?? ""), 40)}`;
    default:
      return name;
  }
}

/**
 * 로그 줄들 → 채팅 줄. 차례 스크립트가 덧붙이는 줄(mole_push·mole_exit)도 읽는다.
 * idBase·at은 같은 줄을 두 번 읽어도 같은 id가 나오게(번호 = 차례 안 줄 번호).
 */
export function parseStream(lines: string[], idBase: string, startIndex: number, at: number): { items: AgentItem[]; finished: boolean } {
  const items: AgentItem[] = [];
  let finished = false;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const id = `${idBase}-${startIndex + i}`;
    let data: StreamLine;
    try {
      data = JSON.parse(line) as StreamLine;
    } catch {
      // claude가 JSON이 아닌 줄을 내면(인증 실패 등) 오류로 보인다.
      if (/error|invalid|unauthor|denied|not found|fatal/i.test(line)) items.push({ id, kind: "error", text: short(line, 300), at });
      return;
    }
    if (data.type === "assistant" && Array.isArray(data.message?.content)) {
      data.message.content.forEach((block, j) => {
        if (block.type === "text" && block.text?.trim()) items.push({ id: `${id}.${j}`, kind: "text", text: block.text.trim(), at });
        else if (block.type === "tool_use" && block.name) items.push({ id: `${id}.${j}`, kind: "tool", text: toolLine(block.name, block.input), at });
      });
    } else if (data.type === "result") {
      if (data.is_error || (data.subtype && data.subtype !== "success")) {
        items.push({ id, kind: "error", text: short(data.result?.trim() || `멈춤 · ${data.subtype ?? "오류"}`, 300), at });
      }
    } else if (data.type === "mole_push") {
      items.push({ id, kind: data.ok ? "done" : "error", text: data.ok ? `${data.branch ?? ""}에 올림` : `올리기 실패 · ${short(data.text ?? "", 200)}`, at });
    } else if (data.type === "mole_exit") {
      finished = true;
      if (data.code && data.code !== 0 && !items.some((x) => x.kind === "error")) items.push({ id, kind: "error", text: `끝남 · 코드 ${data.code}`, at });
    }
  });
  return { items, finished };
}

/** 지금 쓴 로그 글 → (다 끝난 줄들, 다음에 읽을 바이트 위치). 마지막 줄이 아직 덜 써졌으면 남겨 둔다. */
export function completeLines(text: string, offset: number): { lines: string[]; next: number } {
  const end = text.lastIndexOf("\n");
  if (end < 0) return { lines: [], next: offset };
  const done = text.slice(0, end + 1);
  return { lines: done.split("\n").slice(0, -1), next: offset + Buffer.byteLength(done, "utf8") };
}

/* ── 차례 스크립트 ─────────────────────────────── */

export const WORK_DIR = "/vercel/sandbox/repo";
export const LOG_DIR = "/vercel/sandbox/.mole";

/** 에이전트에게 늘 붙이는 지시. 사람 이름·키는 넣지 않는다. */
export function systemNote(project: { title: string; problem: string; branch: string }): string {
  return [
    `이 저장소는 "${project.title}" 프로젝트다. ${project.problem ? `풀려는 문제: ${project.problem}` : ""}`.trim(),
    "사용자는 채팅 화면만 본다. 답은 한국어로, 짧게, 한 일과 결과 위주로.",
    `작업 브랜치는 ${project.branch}다. 다른 브랜치로 바꾸거나 강제로 푸시하지 않는다.`,
    "코드를 고쳤으면 테스트·빌드가 있으면 돌려 보고, 커밋은 한국어 한 줄로 남긴다. 푸시는 차례가 끝나면 서비스가 한다.",
    "비밀 값(환경 변수의 키·토큰)을 파일·커밋·답에 쓰지 않는다.",
  ].join("\n");
}

/**
 * 차례 하나를 도는 bash 스크립트. 값(프롬프트·키·토큰)은 모두 환경 변수로 받는다 — 스크립트 글에 넣지 않는다.
 * 필요한 환경 변수: MOLE_PROMPT · MOLE_SYSTEM · MOLE_BRANCH · MOLE_MODEL · MOLE_LOG · MOLE_CONTINUE(1/0) · GIT_TOKEN
 *   + ANTHROPIC_API_KEY 또는 CLAUDE_CODE_OAUTH_TOKEN.
 */
export function turnScript(): string {
  return [
    "set -u",
    `cd ${WORK_DIR}`,
    'CONT=""; if [ "${MOLE_CONTINUE:-0}" = "1" ]; then CONT="--continue"; fi',
    'claude -p "$MOLE_PROMPT" $CONT --output-format stream-json --verbose --permission-mode bypassPermissions --model "$MOLE_MODEL" --append-system-prompt "$MOLE_SYSTEM" >> "$MOLE_LOG" 2>&1',
    "CODE=$?",
    'if [ -n "$(git status --porcelain)" ]; then git add -A && git commit -q -m "에이전트 작업" >/dev/null 2>&1; fi',
    'if OUT=$(git push -q -u origin "HEAD:refs/heads/$MOLE_BRANCH" 2>&1); then',
    '  printf \'{"type":"mole_push","ok":true,"branch":"%s"}\\n\' "$MOLE_BRANCH" >> "$MOLE_LOG"',
    "else",
    '  MSG=$(printf "%s" "$OUT" | tail -n 1 | tr -d \'"\\\\\' | cut -c1-200)',
    '  printf \'{"type":"mole_push","ok":false,"text":"%s"}\\n\' "$MSG" >> "$MOLE_LOG"',
    "fi",
    'printf \'{"type":"mole_exit","code":%d}\\n\' "$CODE" >> "$MOLE_LOG"',
  ].join("\n");
}

/**
 * 작업 공간을 처음 만들 때 한 번: git 자격 증명(GIT_TOKEN 환경 변수에서 — 파일에 남기지 않음) · 저장소 받기 ·
 * 작업 브랜치(원격에 있으면 그것) · Claude Code 설치. 필요한 환경 변수: MOLE_REPO · MOLE_BRANCH · GIT_TOKEN.
 */
export function prepareScript(): string {
  return [
    "set -e",
    "git config --global user.name \"mole agent\"",
    "git config --global user.email \"agent@users.noreply.github.com\"",
    "git config --global credential.helper '!f() { echo username=x-access-token; echo \"password=$GIT_TOKEN\"; }; f'",
    `mkdir -p ${LOG_DIR}`,
    `if [ ! -d ${WORK_DIR}/.git ]; then git clone -q "https://github.com/$MOLE_REPO.git" ${WORK_DIR}; fi`,
    `cd ${WORK_DIR}`,
    'if git ls-remote --exit-code --heads origin "$MOLE_BRANCH" >/dev/null 2>&1; then git fetch -q origin "$MOLE_BRANCH" && git checkout -q -B "$MOLE_BRANCH" FETCH_HEAD; else git checkout -q -B "$MOLE_BRANCH"; fi',
    "command -v claude >/dev/null 2>&1 || npm install -g --silent @anthropic-ai/claude-code >/dev/null 2>&1 || sudo npm install -g --silent @anthropic-ai/claude-code >/dev/null",
    "command -v claude >/dev/null",
  ].join("\n");
}
