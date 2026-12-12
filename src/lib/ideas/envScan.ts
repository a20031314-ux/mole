import type { KeyKind, KeyNeed } from "@community/core/keys.ts";
import { ALL_KEYS } from "../keys/registry.ts";

/**
 * 프로젝트 방 "만들기 › 키" — 연결한 저장소의 코드가 읽는 환경 변수(API 키)를 찾아 서비스별로 보여 준다. 순수 함수만.
 *
 * 찾는 곳(scanText):
 *   코드     process.env.X · process.env["X"] · const { X } = process.env · import.meta.env.X · Deno/Bun.env
 *            Python os.environ[…]·os.getenv · Go os.Getenv · Ruby ENV[…] · PHP getenv·$_ENV·env() · Java/Kotlin System.getenv
 *            Rust env::var · Dart String.fromEnvironment·dotenv.env · Swift ProcessInfo…environment
 *   워크플로 .github/workflows/*.yml의 ${{ secrets.X }} → GitHub Secrets에 넣을 것
 *   예시     .env.example·.env.sample·.env.template의 X= 줄
 *   스크립트 scripts/·tools/·bin/ 코드 — 찾기는 하되 넣을 곳은 처음부터 고르지 않음(로컬·CI 도구)
 *   .claude·.vscode 같은 점 폴더는 .github 워크플로 말고는 안 본다.
 * 값은 읽지 않는다(이름만). 플랫폼이 넣는 값(NODE_ENV·VERCEL_URL…)은 뺀다(SYSTEM_NAMES).
 *
 * 서비스 알아보기(keyInfo): 엔진 키 명세(ALL_KEYS — 엔진으로 만든 앱은 이름이 같다) → 이름 앞부분 표(SERVICES).
 * 화면 줄(keyRows): 어디서 쓰나 · 어느 서비스 · 발급 링크 · Vercel·GitHub에 들어 있나 · 어디에 넣으면 되나.
 */

export type EnvFrom = "code" | "script" | "workflow" | "example";
export type EnvHit = { name: string; path: string; line: number; from: EnvFrom };

/** 키 이름 모양(대문자·숫자·_). */
export const ENV_NAME = /^[A-Z_][A-Z0-9_]{1,99}$/;

/** 플랫폼·런타임·CI가 넣는 값 — 사람이 넣을 키가 아님. */
const SYSTEM_EXACT = new Set([
  "NODE_ENV", "PORT", "HOST", "HOSTNAME", "PWD", "HOME", "PATH", "USER", "SHELL", "TMPDIR", "TZ", "LANG", "CI", "DEBUG",
  "VERCEL", "VERCEL_ENV", "VERCEL_URL", "VERCEL_REGION", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_DEPLOYMENT_ID",
  "NEXT_RUNTIME", "NEXT_PHASE", "NEXT_PUBLIC_VERCEL_ENV", "NEXT_PUBLIC_VERCEL_URL",
  "CAPACITOR_STATIC", "CAPACITOR_DEV_SERVER_URL", "MODE", "DEV", "PROD", "SSR", "BASE_URL",
  "GITHUB_ACTIONS", "GITHUB_WORKSPACE", "GITHUB_SHA", "GITHUB_REF", "GITHUB_REPOSITORY", "GITHUB_RUN_ID", "GITHUB_EVENT_NAME", "GITHUB_OUTPUT", "GITHUB_ENV",
  "ANDROID_HOME", "ANDROID_SDK_ROOT", "JAVA_HOME", "XDG_CONFIG_HOME", "APPDATA", "LOCALAPPDATA", "USERPROFILE", "TERM", "EDITOR",
  "AWS_LAMBDA_FUNCTION_NAME", "AWS_REGION", "K_SERVICE", "RENDER", "NETLIFY", "FLY_APP_NAME",
]);
const SYSTEM_PREFIX = /^(VERCEL_GIT_|NEXT_PUBLIC_VERCEL_GIT_|RUNNER_|ACTIONS_|npm_)/;

export function isSystemName(name: string): boolean {
  return SYSTEM_EXACT.has(name) || SYSTEM_PREFIX.test(name);
}

const N = "([A-Z_][A-Z0-9_]{1,99})";
const Q = `["'\`]`;
/** 코드 모양들 — 한 줄씩 본다. */
const CODE_PATTERNS: RegExp[] = [
  new RegExp(`process\\.env\\.${N}\\b`, "g"),
  new RegExp(`process\\.env\\[\\s*${Q}${N}${Q}\\s*\\]`, "g"),
  new RegExp(`import\\.meta\\.env\\.${N}\\b`, "g"),
  new RegExp(`(?:Deno\\.env\\.get|Bun\\.env\\.get)\\(\\s*${Q}${N}${Q}`, "g"),
  new RegExp(`Bun\\.env\\.${N}\\b`, "g"),
  new RegExp(`os\\.environ\\[\\s*${Q}${N}${Q}\\s*\\]`, "g"),
  new RegExp(`os\\.environ\\.get\\(\\s*${Q}${N}${Q}`, "g"),
  new RegExp(`os\\.getenv\\(\\s*${Q}${N}${Q}`, "g"),
  new RegExp(`os\\.(?:Getenv|LookupEnv)\\(\\s*"${N}"`, "g"),
  new RegExp(`\\bENV(?:\\.fetch\\(\\s*|\\[\\s*)${Q}${N}${Q}`, "g"),
  new RegExp(`\\bgetenv\\(\\s*${Q}${N}${Q}`, "g"),
  new RegExp(`\\$_(?:ENV|SERVER)\\[\\s*${Q}${N}${Q}`, "g"),
  new RegExp(`System\\.getenv\\(\\s*"${N}"`, "g"),
  new RegExp(`env(?:::var|!)\\(\\s*"${N}"`, "g"),
  new RegExp(`String\\.fromEnvironment\\(\\s*${Q}${N}${Q}`, "g"),
  new RegExp(`dotenv\\.(?:env\\[|get\\()\\s*${Q}${N}${Q}`, "g"),
  new RegExp(`processInfo\\.environment\\[\\s*"${N}"`, "g"),
];
/** PHP·Laravel env('X') — 다른 언어의 env(...)는 함수 이름이 흔해서 .php에서만. */
const PHP_ENV = new RegExp(`\\benv\\(\\s*${Q}${N}${Q}`, "g");
/** const { A, B: b, C = "x" } = process.env */
const DESTRUCTURE = /\{([^{}]{1,400})\}\s*=\s*(?:process\.env|import\.meta\.env)\b/g;
const WORKFLOW_SECRET = /\$\{\{\s*secrets\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
const EXAMPLE_LINE = /^\s*(?:export\s+)?([A-Z_][A-Z0-9_]{1,99})\s*=/;

/** 점 폴더(.claude·.vscode 등 — 도구 설정)는 .github 워크플로만 본다. */
const DOT_DIR = /(^|\/)\.(?!github\/)[^/]+\//;
/** 로컬·CI 도구 스크립트 — 배포된 앱이 읽는 키가 아님(넣을 곳을 처음부터 고르지 않음). */
const SCRIPT_DIR = /^(scripts?|tools|bin|\.husky)\//;
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.svelte-kit|\.vercel|vendor|coverage|\.engine|Pods|DerivedData|__pycache__|\.venv|venv)\//;
const CODE_FILE = /\.(tsx?|jsx?|mjs|cjs|mts|cts|vue|svelte|astro|py|rb|go|php|java|kt|kts|swift|dart|rs)$/i;
const TEST_FILE = /(\.(test|spec)\.[a-z]+$|(^|\/)(__tests__|__mocks__|e2e|fixtures)\/)/i;
const EXAMPLE_FILE = /(^|\/)\.env(\.[a-z]+)*\.(example|sample|template|dist|defaults)$|(^|\/)(example|sample)\.env$/i;
const WORKFLOW_FILE = /^\.github\/workflows\/[^/]+\.ya?ml$/;

/** 이 파일을 읽어 볼까(크기는 바이트). 실제 값이 든 .env·.env.local은 읽지 않는다. */
export function scanKind(path: string, size = 0): EnvFrom | null {
  if (size > 400_000) return null;
  if (WORKFLOW_FILE.test(path)) return "workflow";
  if (SKIP_DIR.test(path) || DOT_DIR.test(path)) return null;
  if (EXAMPLE_FILE.test(path)) return "example";
  if (CODE_FILE.test(path) && !TEST_FILE.test(path) && !/\.d\.ts$/.test(path)) return SCRIPT_DIR.test(path) ? "script" : "code";
  return null;
}

/** 읽을 파일 순서: 예시·워크플로 먼저, 그다음 설정·서버 쪽 코드(짧은 경로부터). limit개까지. */
export function pickScanFiles<T extends { path: string; size?: number }>(blobs: T[], limit = 1500): T[] {
  const rank = (p: string) => {
    const kind = scanKind(p);
    if (kind === "example" || kind === "workflow") return 0;
    if (kind === "script") return 3;
    if (/(^|\/)(config|env|lib\/server|server|api|app\/api|routes|keys)\b/i.test(p) || /\.config\.[a-z]+$/.test(p)) return 1;
    return 2;
  };
  return blobs
    .filter((b) => scanKind(b.path, b.size ?? 0) !== null)
    .sort((a, b) => rank(a.path) - rank(b.path) || a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path))
    .slice(0, limit);
}

/** 파일 하나에서 키 이름 찾기. */
export function scanText(path: string, text: string): EnvHit[] {
  const from = scanKind(path);
  if (!from) return [];
  const out: EnvHit[] = [];
  const seen = new Set<string>();
  const add = (name: string, line: number, kind: EnvFrom) => {
    if (!ENV_NAME.test(name) || isSystemName(name)) return;
    if (kind === "workflow" && name === "GITHUB_TOKEN") return; // Actions가 늘 넣어 줌
    const key = `${name}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name, path, line, from: kind });
  };
  const lines = text.split(/\r?\n/);
  if (from === "example") {
    lines.forEach((l, i) => {
      if (/^\s*#/.test(l)) return;
      const m = EXAMPLE_LINE.exec(l);
      if (m) add(m[1], i + 1, "example");
    });
    return out;
  }
  if (from === "workflow") {
    lines.forEach((l, i) => {
      for (const m of l.matchAll(WORKFLOW_SECRET)) add(m[1], i + 1, "workflow");
    });
    return out;
  }
  const php = /\.php$/i.test(path);
  lines.forEach((l, i) => {
    if (l.length > 2000) return; // 줄 하나가 긴 파일(번들·압축)은 건너뜀
    for (const re of CODE_PATTERNS) for (const m of l.matchAll(re)) add(m[1], i + 1, from);
    if (php) for (const m of l.matchAll(PHP_ENV)) add(m[1], i + 1, from);
  });
  // 구조 분해는 여러 줄에 걸칠 수 있어 파일 전체로.
  for (const m of text.matchAll(DESTRUCTURE)) {
    const line = text.slice(0, m.index).split("\n").length;
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/[:=\s]/)[0];
      if (name) add(name, line, from);
    }
  }
  return out;
}

/* ── 서비스 알아보기 ───────────────────────────── */

export type EnvKind = Exclude<KeyKind, "dev" | "linked"> | "linked";
export type KeyInfo = {
  service: string;
  /** 발급 화면(또는 대시보드). */
  url: string;
  /** 어디서 발급하나(한 줄). 모르면 "". */
  how: string;
  kind: EnvKind;
  need: KeyNeed | "";
  /** 만들기 버튼으로 넣을 무작위 바이트 수(0 = 직접 발급). */
  generateBytes: number;
  /** 형식 검사(확실한 것만). */
  pattern: string;
  /** 무엇에 쓰나(엔진 명세에 있을 때만). */
  purpose: string;
};

type Service = { re: RegExp; service: string; url: string; how?: string };
/** 이름 앞부분 → 서비스. 위에서부터 처음 맞는 것. NEXT_PUBLIC_·VITE_·EXPO_PUBLIC_은 떼고 본다. */
const SERVICES: Service[] = [
  { re: /^(PORTONE|PAY_PORTONE|IMP|IAMPORT)_/, service: "포트원", url: "https://admin.portone.io", how: "관리자 콘솔 → 결제 연동 → 연동 정보" },
  { re: /^TOSS(PAYMENTS)?_/, service: "토스페이먼츠", url: "https://developers.tosspayments.com/my/api-keys", how: "개발자센터 → API 키" },
  { re: /^(STRIPE|PAY_STRIPE)_/, service: "Stripe", url: "https://dashboard.stripe.com/apikeys", how: "Developers → API keys" },
  { re: /^(REVENUECAT|RC|IAP)_/, service: "RevenueCat", url: "https://app.revenuecat.com", how: "Project settings → API keys" },
  { re: /^KAKAO_/, service: "카카오", url: "https://developers.kakao.com/console/app", how: "내 애플리케이션 → 앱 키" },
  { re: /^NAVER_/, service: "네이버", url: "https://developers.naver.com/apps", how: "Application → 내 애플리케이션" },
  { re: /^(GOOGLE_(CLIENT|OAUTH)|GOOGLE_MAPS|GOOGLE_API)/, service: "Google Cloud", url: "https://console.cloud.google.com/apis/credentials", how: "API 및 서비스 → 사용자 인증 정보" },
  { re: /^(GEMINI|GOOGLE_AI|GOOGLE_GENERATIVE_AI)_/, service: "Google AI Studio", url: "https://aistudio.google.com/apikey" },
  { re: /^FIREBASE_/, service: "Firebase", url: "https://console.firebase.google.com", how: "프로젝트 설정 → 일반·서비스 계정" },
  { re: /^APPLE_/, service: "Apple", url: "https://developer.apple.com/account/resources/authkeys/list", how: "Certificates, IDs & Profiles → Keys" },
  { re: /^(ANTHROPIC|CLAUDE)_/, service: "Anthropic", url: "https://console.anthropic.com/settings/keys", how: "Claude Console → API Keys" },
  { re: /^OPENAI_/, service: "OpenAI", url: "https://platform.openai.com/api-keys" },
  { re: /^(MISTRAL)_/, service: "Mistral", url: "https://console.mistral.ai/api-keys" },
  { re: /^(ELEVENLABS|ELEVEN)_/, service: "ElevenLabs", url: "https://elevenlabs.io/app/settings/api-keys" },
  { re: /^SUPABASE_/, service: "Supabase", url: "https://supabase.com/dashboard/project/_/settings/api", how: "Project Settings → API" },
  { re: /^(UPSTASH|KV_REST_API|KV_URL|REDIS_URL|REDIS_)/, service: "Upstash Redis", url: "https://console.upstash.com", how: "Vercel Storage에서 연결하면 자동으로 들어감" },
  { re: /^(DATABASE_URL|POSTGRES_|PG(HOST|USER|PASSWORD|DATABASE)|NEON_)/, service: "데이터베이스", url: "https://vercel.com/dashboard/stores", how: "Vercel Storage(Neon) 연결 또는 DB 접속 주소" },
  { re: /^(MONGODB|MONGO)_/, service: "MongoDB Atlas", url: "https://cloud.mongodb.com" },
  { re: /^BLOB_READ_WRITE_TOKEN$/, service: "Vercel Blob", url: "https://vercel.com/dashboard/stores", how: "Vercel Storage → Blob 연결" },
  { re: /^RESEND_/, service: "Resend", url: "https://resend.com/api-keys" },
  { re: /^SENDGRID_/, service: "SendGrid", url: "https://app.sendgrid.com/settings/api_keys" },
  { re: /^TWILIO_/, service: "Twilio", url: "https://console.twilio.com" },
  { re: /^(SOLAPI|COOLSMS)_/, service: "솔라피(문자)", url: "https://console.solapi.com/credentials" },
  { re: /^AWS_/, service: "AWS", url: "https://console.aws.amazon.com/iam/home#/security_credentials" },
  { re: /^(CLOUDFLARE|CF)_/, service: "Cloudflare", url: "https://dash.cloudflare.com/profile/api-tokens" },
  { re: /^(GITHUB|GH)_/, service: "GitHub", url: "https://github.com/settings/personal-access-tokens/new" },
  { re: /^SENTRY_/, service: "Sentry", url: "https://sentry.io/settings/account/api/auth-tokens/" },
  { re: /^(VAPID|WEB_PUSH|WEBPUSH)_/, service: "웹 푸시", url: "", how: "npx web-push generate-vapid-keys" },
  { re: /^CLERK_/, service: "Clerk", url: "https://dashboard.clerk.com" },
  { re: /^(AUTH0)_/, service: "Auth0", url: "https://manage.auth0.com" },
  { re: /^SLACK_/, service: "Slack", url: "https://api.slack.com/apps" },
  { re: /^DISCORD_/, service: "Discord", url: "https://discord.com/developers/applications" },
  { re: /^EXPO_/, service: "Expo", url: "https://expo.dev/settings/access-tokens" },
  { re: /^MAPBOX_/, service: "Mapbox", url: "https://account.mapbox.com/access-tokens/" },
  { re: /^ALGOLIA_/, service: "Algolia", url: "https://dashboard.algolia.com/account/api-keys" },
  { re: /^(POSTHOG)_/, service: "PostHog", url: "https://app.posthog.com/settings/project" },
  { re: /^(LIVEKIT)_/, service: "LiveKit", url: "https://cloud.livekit.io" },
  { re: /^(PUSHER)_/, service: "Pusher", url: "https://dashboard.pusher.com" },
  { re: /^(ABLY)_/, service: "Ably", url: "https://ably.com/accounts" },
];

/** 무작위로 만들어 넣으면 되는 비밀(이 앱 안에서 정하는 열쇠). */
const GENERATED = /^(AUTH|NEXTAUTH|JWT|SESSION|COOKIE|CRON|ENCRYPTION|SIGNING|APP|KEYS|WEBHOOK_SIGNING|OPS|ADMIN)_(SECRET|KEY)$|^(SECRET_KEY|ENCRYPTION_KEY|APP_SECRET)$/;
const SETTING = /(_URL|_HOST|_DOMAIN|_REGION|_MODEL|_NAME|_MODE|_ENABLED|_LEVEL|_LOCALE|_TIMEZONE|_VERSION|_LIMIT|_DAYS|_COUNT|_ORIGIN)$/;
const PUBLIC_PREFIX = /^(NEXT_PUBLIC_|VITE_|EXPO_PUBLIC_|PUBLIC_|REACT_APP_|NUXT_PUBLIC_)/;

const SPEC = new Map(ALL_KEYS.map((k) => [k.name, k]));

export function keyInfo(name: string): KeyInfo {
  const spec = SPEC.get(name);
  const bare = name.replace(PUBLIC_PREFIX, "");
  const found = SERVICES.find((s) => s.re.test(bare));
  if (spec) {
    return {
      service: spec.service || found?.service || "",
      url: spec.issue?.url || found?.url || "",
      how: spec.issue?.how || (spec.generateWith ? spec.generateWith : found?.how ?? ""),
      kind: spec.kind === "dev" ? "setting" : spec.kind,
      need: spec.need,
      generateBytes: spec.kind === "generated" ? (spec.generateBytes ?? 0) : 0,
      pattern: spec.pattern ?? "",
      purpose: spec.purpose,
    };
  }
  const isPublic = PUBLIC_PREFIX.test(name);
  const generated = !isPublic && GENERATED.test(name);
  // 모델·모드·한도 같은 설정값은 서비스가 있어도 설정값. 서비스의 …_URL(Supabase 주소 등)은 발급받는 값이라 그대로.
  const setting = SETTING.test(name) && (!found || !/_URL$/.test(name));
  const kind: EnvKind = isPublic ? "public" : generated ? "generated" : setting ? "setting" : "secret";
  return { service: found?.service ?? "", url: found?.url ?? "", how: found?.how ?? "", kind, need: "", generateBytes: generated ? 32 : 0, pattern: "", purpose: "" };
}

/* ── 화면 줄 ───────────────────────────── */

/** 들어 있나: set = 있음 · missing = 없음 · unknown = 연결 안 해서 모름. */
export type PlaceState = "set" | "missing" | "unknown";

export type EnvKeyRow = KeyInfo & {
  name: string;
  /** 쓰는 곳(앞 5개) — 저장소 경로·줄. */
  where: { path: string; line: number }[];
  uses: number;
  from: EnvFrom[];
  vercel: PlaceState;
  github: PlaceState;
  /** 넣을 곳 처음 값: 코드·예시 → Vercel(서버가 읽음), 워크플로 → GitHub Secrets(Actions가 읽음). */
  toVercel: boolean;
  toGithub: boolean;
  /** 지금 넣어야 하나(넣을 곳 중 하나라도 없음). 모르면 false. */
  todo: boolean;
};

export type PlaceStates = { vercel: Set<string> | null; github: Set<string> | null };

export function keyRows(hits: EnvHit[], places: PlaceStates): EnvKeyRow[] {
  const byName = new Map<string, EnvHit[]>();
  for (const hit of hits) byName.set(hit.name, [...(byName.get(hit.name) ?? []), hit]);
  const rows: EnvKeyRow[] = [];
  for (const [name, list] of byName) {
    const info = keyInfo(name);
    const from = (["code", "script", "workflow", "example"] as const).filter((f) => list.some((h) => h.from === f));
    const toVercel = from.includes("code") || from.includes("example");
    const toGithub = from.includes("workflow") && !name.startsWith("GITHUB_");
    const vercel: PlaceState = places.vercel ? (places.vercel.has(name) ? "set" : "missing") : "unknown";
    const github: PlaceState = places.github ? (places.github.has(name) ? "set" : "missing") : "unknown";
    const where = list
      .slice()
      .sort((a, b) => (a.from === "code" ? 0 : a.from === "script" ? 2 : 1) - (b.from === "code" ? 0 : b.from === "script" ? 2 : 1) || a.path.localeCompare(b.path) || a.line - b.line)
      .slice(0, 5)
      .map((h) => ({ path: h.path, line: h.line }));
    const todo = (toVercel && vercel === "missing" && info.need !== "optional") || (toGithub && github === "missing");
    rows.push({ ...info, name, where, uses: list.length, from, vercel, github, toVercel, toGithub, todo });
  }
  // 넣을 것 → 모름 → 들어 있음 → 설정값 → 도구 스크립트에서만 쓰는 것.
  const order = (r: EnvKeyRow) => (r.todo ? 0 : !r.toVercel && !r.toGithub ? 5 : r.kind === "setting" ? 4 : r.vercel === "unknown" && r.github === "unknown" ? 1 : 2);
  // 서비스를 모르는 키는 같은 순서 안에서 뒤로.
  return rows.sort((a, b) => order(a) - order(b) || Number(!a.service) - Number(!b.service) || a.service.localeCompare(b.service) || a.name.localeCompare(b.name));
}

/** 체크리스트 한 줄용: 넣어야 할 것 / 찾은 것(설정값 빼고). */
export function keysSummary(rows: EnvKeyRow[]): { todo: number; total: number; known: boolean } {
  const keys = rows.filter((r) => r.kind !== "setting");
  return { todo: keys.filter((r) => r.todo).length, total: keys.length, known: rows.some((r) => r.vercel !== "unknown" || r.github !== "unknown") };
}

/** 넣을 값 검사. 이름은 키 모양, 값은 비어 있지 않고 64KB 이하. GitHub Secrets는 GITHUB_로 시작하는 이름을 못 씀. */
export function entryError(name: string, value: string, dest: { vercel: boolean; github: boolean }): string {
  if (!ENV_NAME.test(name)) return "BAD_NAME";
  const v = value.trim();
  if (!v) return "EMPTY";
  if (v.length > 64_000) return "TOO_LONG";
  if (!dest.vercel && !dest.github) return "NO_DEST";
  if (dest.github && /^GITHUB_/.test(name)) return "GITHUB_RESERVED";
  const pattern = keyInfo(name).pattern;
  if (pattern) {
    try {
      if (!new RegExp(pattern).test(v)) return "BAD_FORMAT";
    } catch {
      /* 명세의 정규식이 틀리면 형식은 안 봄 */
    }
  }
  return "";
}

/** 화면에 보일 토큰 꼬리(앞은 가림). */
export function tailOf(token: string): string {
  const t = token.trim();
  return t.length <= 8 ? "••••" : `••••${t.slice(-4)}`;
}
