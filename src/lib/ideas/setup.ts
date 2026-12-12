/**
 * 프로젝트 방 시작 단계(`ideas` 모듈) — 순수 함수만.
 *
 * 새 방에서 소프트웨어 프로젝트를 갖추는 순서: ① 편집 환경 → ② 저장소 → ③ 데모 → ④ 구조도.
 * 단계마다 "끝났는지"는 사람이 누르는 게 아니라 방 상태로 판단한다(자동 확인):
 *   ① 에이전트를 골랐음(Claude Code 또는 없음)
 *   ② 저장소를 적었고 그 저장소의 웹훅 이벤트(ping 등)를 한 번이라도 받았음
 *   ③ 데모 주소가 있음(직접 적거나, 웹훅이 Production 배포 성공을 받아 채움)
 *   ④ 구조도를 한 번이라도 가져왔음
 * "코드 없는 프로젝트"(skip)면 시작 카드를 접는다. 설정 ⋯에서 다시 켤 수 있다.
 *
 * 에이전트 편집 환경은 저장소 안에서 돈다(Claude Code GitHub Actions — 이슈·PR에서 @claude).
 * 방은 저장소에 넣을 글(AGENTS.md 초안·워크플로 파일)만 만들어 준다. 키는 팀 것(저장소 Secrets) — AI 비용은 팀이 낸다:
 *   구독(oauth): 팀원 한 명의 Claude Pro·Max 구독 토큰(`claude setup-token`으로 발급) → Secret CLAUDE_CODE_OAUTH_TOKEN
 *   API 키(api): Anthropic API 키 → Secret ANTHROPIC_API_KEY
 */

export type SetupAgent = "" | "claude" | "none";
export const SETUP_AGENTS: readonly SetupAgent[] = ["claude", "none"];
export const SETUP_MODELS = ["claude-sonnet-5-5", "claude-opus-5-5"] as const;
export type SetupModel = (typeof SETUP_MODELS)[number];
export type SetupAuth = "oauth" | "api";
export const SETUP_AUTHS: readonly SetupAuth[] = ["oauth", "api"];
/** 인증 방식마다 저장소 Secret 이름. */
export const AGENT_SECRET: Record<SetupAuth, string> = { oauth: "CLAUDE_CODE_OAUTH_TOKEN", api: "ANTHROPIC_API_KEY" };

export type RoomSetup = {
  agent: SetupAgent;
  model: SetupModel;
  /** 에이전트 인증: 구독 토큰(oauth) 또는 API 키(api). */
  auth: SetupAuth;
  /** 그 저장소의 웹훅 이벤트를 처음 받은 시각. 0 = 아직. */
  hookAt: number;
  /** 코드 없는 프로젝트 — 시작 카드 접기. */
  skip: boolean;
};

export const emptySetup = (): RoomSetup => ({ agent: "", model: "claude-sonnet-5-5", auth: "oauth", hookAt: 0, skip: false });

export type SetupStep = "agent" | "repo" | "demo" | "structure";
export const SETUP_STEPS: readonly SetupStep[] = ["agent", "repo", "demo", "structure"];

type SetupInput = { setup: RoomSetup; repo: string; demoUrl: string; structureUrl: string; hasStructure: boolean };

/** 단계마다 끝났나. */
export function setupState(room: SetupInput): Record<SetupStep, boolean> {
  return {
    agent: room.setup.agent !== "",
    repo: Boolean(room.repo) && room.setup.hookAt > 0,
    demo: Boolean(room.demoUrl),
    structure: Boolean(room.structureUrl) && room.hasStructure,
  };
}

/** 지금 할 단계(앞에서부터 처음 안 끝난 것). 다 끝났으면 null. */
export function currentStep(room: SetupInput): SetupStep | null {
  const state = setupState(room);
  return SETUP_STEPS.find((s) => !state[s]) ?? null;
}

/**
 * 시작 카드를 보일까: 접지 않았고 아직 안 끝난 단계가 있음.
 * 데모와 구조도가 이미 있는 방(이 흐름 전에 설정에서 연결한 방 포함)은 목적을 이뤘으니 보이지 않는다.
 */
export function showSetup(room: SetupInput): boolean {
  const state = setupState(room);
  if (room.setup.skip || (state.demo && state.structure)) return false;
  return currentStep(room) !== null;
}

/** 고치기 요청 정리: 모르는 값은 무시(그대로 둠). */
export function cleanSetupPatch(input: Record<string, unknown>): Partial<Pick<RoomSetup, "agent" | "model" | "auth" | "skip">> {
  const patch: Partial<Pick<RoomSetup, "agent" | "model" | "auth" | "skip">> = {};
  const auth = SETUP_AUTHS.find((a) => a === input.auth);
  if (auth) patch.auth = auth;
  const agent = SETUP_AGENTS.find((a) => a === input.agent);
  if (agent) patch.agent = agent;
  const model = SETUP_MODELS.find((m) => m === input.model);
  if (model) patch.model = model;
  if (typeof input.skip === "boolean") patch.skip = input.skip;
  return patch;
}

/**
 * 배포 상태 이벤트가 "운영 배포"인가 — Vercel은 environment "Production",
 * GitHub 배포 API는 production_environment: true.
 */
export function isProductionDeploy(deployment: { environment?: unknown; production_environment?: unknown } | undefined, statusEnvironment?: unknown): boolean {
  if (!deployment) return false;
  if (deployment.production_environment === true) return true;
  const env = String(deployment.environment ?? statusEnvironment ?? "").toLowerCase();
  return env === "production";
}

/** 저장소의 구조도 기본 위치(엔진 앱과 같은 public/structure.json). */
export function suggestStructureUrl(repo: string): string {
  return repo ? `https://raw.githubusercontent.com/${repo}/HEAD/public/structure.json` : "";
}

/** GitHub에서 바로 여는 주소들. */
export function githubLinks(repo: string) {
  const base = `https://github.com/${repo}`;
  return {
    hooks: `${base}/settings/hooks/new`,
    secrets: `${base}/settings/secrets/actions/new`,
    newFile: (path: string) => `${base}/new/HEAD?filename=${encodeURIComponent(path)}`,
    issue: (title: string, body: string) => `${base}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`,
  };
}

/** 에이전트가 쓰는 워크플로 파일 경로. */
export const AGENT_WORKFLOW_PATH = ".github/workflows/claude.yml";

/** Claude Code GitHub Actions 워크플로(이슈·PR에서 @claude). 키는 인증 방식의 Secret. */
export function agentWorkflow(model: SetupModel, auth: SetupAuth = "oauth"): string {
  return [
    "name: Claude",
    "on:",
    "  issue_comment:",
    "    types: [created]",
    "  pull_request_review_comment:",
    "    types: [created]",
    "  issues:",
    "    types: [opened, assigned]",
    "jobs:",
    "  claude:",
    "    if: (github.event_name != 'issues' && contains(github.event.comment.body, '@claude')) || (github.event_name == 'issues' && contains(github.event.issue.body, '@claude'))",
    "    runs-on: ubuntu-latest",
    "    permissions:",
    "      contents: write",
    "      pull-requests: write",
    "      issues: write",
    "      id-token: write",
    "      actions: read",
    "    steps:",
    "      - uses: actions/checkout@v4",
    "        with:",
    "          fetch-depth: 1",
    "      - uses: anthropics/claude-code-action@v1",
    "        with:",
    auth === "oauth" ? "          claude_code_oauth_token: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}" : "          anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}",
    `          claude_args: --model ${model}`,
    "",
  ].join("\n");
}

type AgentsInput = {
  title: string;
  problem: string;
  roles: { id: string; name: string }[];
  paths: Record<string, string[]>;
};

/** AGENTS.md 초안 — 방 정보(이름·문제·영역 경로·브랜치 규칙)로. 팀이 고쳐서 넣는다. */
export function agentsMd(card: AgentsInput): string {
  const areas = card.roles
    .map((r) => {
      const paths = card.paths[r.id] ?? [];
      return `- ${r.name}${paths.length ? `: ${paths.join(", ")}` : ""}`;
    })
    .join("\n");
  return [
    `# ${card.title}`,
    "",
    card.problem.trim(),
    "",
    "## 영역",
    areas || "- (아직 없음)",
    "",
    "## 규칙",
    "- 할 일 브랜치 이름은 방에서 복사한 `t/<할 일 id>-…`를 그대로 쓴다(방이 PR을 할 일에 붙인다).",
    "- 한 PR에 한 가지 일. PR 설명에 무엇을 왜 바꿨는지 적는다.",
    "- 테스트·린트가 있으면 PR 전에 돌린다.",
    "",
  ].join("\n");
}

/** 구조도를 에이전트에게 맡기는 이슈 본문(@claude로 시작). structure.json 모양은 방이 읽는 형식 그대로. */
export function structureIssueBody(): string {
  return [
    "@claude 이 저장소 코드를 읽고 `public/structure.json`을 만들어 PR로 올려 줘.",
    "",
    "모양(모르는 칸은 비워도 됨):",
    "```json",
    "{",
    '  "features": [',
    '    { "id": "menu", "label": "메뉴", "summary": "한 줄 설명",',
    '      "actions": [{ "id": "menu.list", "name": "list", "label": "목록 보기", "args": "", "result": "", "note": "", "admin": false }],',
    '      "links": [{ "to": "account", "kind": "requires", "label": "계정" }],',
    '      "files": [{ "kind": "screen", "path": "src/app/menu/page.tsx" }] }',
    "  ],",
    '  "screens": [',
    '    { "id": "home", "label": "홈", "feature": "menu", "image": "",',
    '      "parts": [{ "id": "home.list", "label": "목록", "path": "src/app/page.tsx", "actions": ["menu.list"] }] }',
    "  ]",
    "}",
    "```",
    "",
    "- 기능 = 사용자가 쓰는 기능 묶음(id는 영문 소문자). 동작 = 그 기능의 API·서버 동작.",
    "- 화면 = 앱의 화면(탭·페이지), parts = 화면 안 구역과 그 구역이 부르는 동작 id.",
    "- kind: screen · api · rules · store · test 중 하나.",
  ].join("\n");
}
