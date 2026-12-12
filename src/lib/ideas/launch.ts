/**
 * 저장소 → 출시 가능한 앱(`ideas` 모듈) — 순수 함수만.
 *
 * 방에 저장소를 적으면 서버가 파일 목록과 몇몇 설정 파일을 읽어 지금 어느 단계인지 진단한다(roomAuto.ts runDiagnose):
 *   idea      구상 — 문서·메모뿐(코드 파일 3개 미만)          → 엔진으로 앱 뼈대 만들기
 *   building  제작 중 — 코드는 있는데 배포 주소가 없음         → 있는 코드는 두고 빠진 모듈(로그인·결제·알림…) 채우기
 * 결제는 두 갈래(PAY_MODULES): pay = PG(웹·실물·현장 서비스), iap = 스토어 결제(앱 안 디지털 상품). 체크리스트에선 선택 줄.
 *   web       웹 서비스만 — 웹 화면이 있고 배포 주소가 있음      → Capacitor(원격 껍데기)·PWA로 감싸기
 *   app       이미 앱 — Capacitor·Expo·React Native·Flutter·Android·iOS 프로젝트가 있음 → 데모·구조도만 잇기
 * 어느 길이든 끝은 같다: 데모(배포 주소) · 구조도(roomAuto 자동) · 출시 체크리스트(launchChecklist).
 *
 * 코드를 쓰는 일(뼈대·모듈·감싸기)은 서비스가 하지 않는다. 시작 단계에서 넣은 Claude Code GitHub Actions에
 * @claude 이슈로 맡긴다(launchIssue — 숨은 표시 `<!-- mole-launch:<길> -->`). AI 비용은 팀의 구독·키에서.
 * Vercel 연결·스토어 등록은 사람 계정이 필요해 체크리스트에서 링크로 연다.
 */

export type RepoStage = "idea" | "building" | "web" | "app";
export const REPO_STAGES: readonly RepoStage[] = ["idea", "building", "web", "app"];
export const STAGE_LABEL: Record<RepoStage, string> = { idea: "구상", building: "제작 중", web: "웹만", app: "앱" };

export type NativeKind = "" | "capacitor" | "expo" | "react-native" | "flutter" | "android" | "ios";

/** 엔진에서 가져다 끼울 수 있는 모듈. paths = 엔진 저장소에서 옮겨 올 코드 위치(이슈 본문에 적음). */
export type LaunchModule = { id: string; label: string; paths: string[]; deps: RegExp; files: RegExp };
export const LAUNCH_MODULES: readonly LaunchModule[] = [
  {
    id: "account",
    label: "로그인",
    paths: ["packages/core/src/account/", "packages/core/src/routes/account/", "packages/core/src/server/accountStore.ts", "packages/core/src/server/authToken.ts"],
    deps: /^(next-auth|@auth\/|@clerk\/|@supabase\/(supabase-js|auth)|firebase|passport|lucia|better-auth|@kinde-oss\/)/,
    files: /(^|\/)(auth|login|signin|sign-in|signup|account)(\/|\.|$)/i,
  },
  {
    id: "pay",
    label: "결제",
    paths: ["src/lib/pay/", "src/lib/server/payStore.ts", "src/app/api/pay/", "packages/core/src/server/memberPay.ts", "packages/core/src/server/stripePay.ts", "packages/core/src/portone/"],
    deps: /^(stripe|@stripe\/|@tosspayments\/|@portone\/|iamport|@paddle\/|@lemonsqueezy\/)/,
    files: /(^|\/)(pay|payment|payments|billing|checkout)(\/|\.|$)/i,
  },
  {
    id: "iap",
    label: "앱 안 결제",
    paths: ["src/lib/iap/", "src/lib/server/iapStore.ts", "src/app/api/iap/"],
    deps: /^(@revenuecat\/|react-native-purchases|react-native-iap|expo-iap|expo-in-app-purchases|cordova-plugin-purchase|@capgo\/native-purchases)/,
    files: /(^|\/)(iap|in-app-purchases?|subscribe|subscription|subscriptions|paywall)(\/|\.|$)/i,
  },
  {
    id: "dm",
    label: "채팅",
    paths: ["packages/core/src/rooms/dm.ts", "packages/core/src/routes/dm.ts", "packages/core/src/server/dmStore.ts", "packages/core/src/rooms/group.ts", "packages/core/src/server/groupStore.ts"],
    deps: /^(socket\.io|socket\.io-client|pusher|pusher-js|ably|@stream-io\/|sendbird|@sendbird\/)/,
    files: /(^|\/)(chat|chats|messages|message|dm|inbox)(\/|\.|$)/i,
  },
  {
    id: "push",
    label: "알림",
    paths: ["packages/core/src/routes/push.ts", "src/lib/push/", "src/app/api/push/"],
    deps: /^(web-push|@capacitor\/push-notifications|onesignal|react-onesignal|@react-native-firebase\/messaging|expo-notifications|firebase-admin)/,
    files: /(^|\/)(push|notifications?)(\/|\.|$)/i,
  },
  {
    id: "media",
    label: "사진 올리기",
    paths: ["packages/core/src/rooms/media.ts"],
    deps: /^(@vercel\/blob|@aws-sdk\/client-s3|aws-sdk|multer|cloudinary|uploadthing|@uploadthing\/)/,
    files: /(^|\/)(upload|uploads|media)(\/|\.|$)/i,
  },
  {
    id: "verify",
    label: "본인인증",
    paths: ["packages/core/src/verify/", "packages/core/src/routes/verify.ts", "packages/core/src/server/identityVerify.ts"],
    deps: /^(@portone\/browser-sdk|iamport-react-native)$/,
    files: /(^|\/)(verify|verification|identity)(\/|\.|$)/i,
  },
  {
    id: "report",
    label: "신고·차단",
    paths: ["packages/core/src/routes/social.ts", "packages/core/src/server/socialStore.ts", "packages/core/src/server/banStore.ts"],
    deps: /^$/,
    files: /(^|\/)(report|reports|block|moderation|ops)(\/|\.|$)/i,
  },
  {
    id: "admin",
    label: "관리자",
    paths: ["src/app/admin/", "src/app/api/admin/"],
    deps: /^(react-admin|@refinedev\/)/,
    files: /(^|\/)(admin|dashboard)(\/|\.|$)/i,
  },
  {
    id: "book",
    label: "예약",
    paths: ["src/lib/book/", "src/app/api/book/"],
    deps: /^(@fullcalendar\/|react-big-calendar|cal\.com)/,
    files: /(^|\/)(book|booking|bookings|reserve|reservation|calendar)(\/|\.|$)/i,
  },
];
export const MODULE_IDS = LAUNCH_MODULES.map((m) => m.id);

/** 결제 모듈 둘 — pay = PG(웹·실물·현장 서비스), iap = 스토어 결제(앱 안 디지털 상품). */
export const PAY_MODULES = ["pay", "iap"] as const;
export const hasPayment = (d: Pick<Diagnosis, "has"> | null): boolean => Boolean(d?.has.some((id) => (PAY_MODULES as readonly string[]).includes(id)));

/** 결제사 가입·키를 넣는 곳 — 앱 안 결제가 있으면 RevenueCat, 아니면 포트원(국내 PG 테스트 채널: 토스페이먼츠 등). */
export const PAY_CONSOLE = { pay: "https://admin.portone.io", iap: "https://app.revenuecat.com" } as const;

export type Diagnosis = {
  at: number;
  /** 진단한 커밋. */
  sha: string;
  stage: RepoStage;
  /** 알아낸 기술(화면 칩) — "Next.js" · "Capacitor" 같은 이름. */
  stack: string[];
  native: NativeKind;
  /** 웹 화면이 있음(프레임워크·index.html·템플릿). */
  web: boolean;
  /** 코드 파일 수(문서·설정 빼고). */
  code: number;
  /** 구상 단계에서 읽을 문서(README·docs/ 등, 12개까지). */
  docs: string[];
  /** 이미 있는 모듈 id(LAUNCH_MODULES). */
  has: string[];
  pwa: boolean;
  privacy: boolean;
  /** 앱 id(Capacitor appId · Expo android.package·ios.bundleIdentifier). 예시 값(com.example…)은 "". */
  appId: string;
  /** 엔진 앱(brand.config.ts + packages/core)인가. */
  engine: boolean;
  /** Claude Code 워크플로 파일이 있음(.github/workflows/claude*.yml). */
  agent: boolean;
};

export type DiagnoseInput = {
  paths: string[];
  /** 읽은 설정 파일 원문(DIAG_FILES 중 있는 것). */
  files: Record<string, string>;
  /** 방의 데모 주소(직접 적었거나 자동으로 찾은 배포 주소). */
  demoUrl: string;
  sha?: string;
  now?: number;
};

/** 진단에 원문이 필요한 파일(있으면 읽음). */
export const DIAG_FILES = ["package.json", "brand.config.ts", "capacitor.config.ts", "capacitor.config.json", "capacitor.config.js", "app.json", "app.config.ts", "app.config.js"] as const;

const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|\.next|vendor|coverage|\.engine)\//;
const DOC = /\.(md|mdx|txt|rst|pdf|docx?|pptx?|png|jpe?g|gif|svg|webp|fig|sketch|excalidraw)$/i;
const CODE = /\.(tsx?|jsx?|mjs|cjs|vue|svelte|astro|dart|kt|kts|java|swift|py|rb|go|php|rs|html?|erb|ejs|hbs)$/i;
const CONFIG = /(^|\/)([^/]+\.config\.[a-z]+|\.eslintrc[^/]*|eslint\.config\.[a-z]+|next-env\.d\.ts|tsconfig[^/]*\.json)$/i;

const WEB_DEPS: [RegExp, string][] = [
  [/^next$/, "Next.js"],
  [/^nuxt$/, "Nuxt"],
  [/^@sveltejs\/kit$/, "SvelteKit"],
  [/^astro$/, "Astro"],
  [/^@remix-run\//, "Remix"],
  [/^gatsby$/, "Gatsby"],
  [/^@angular\/core$/, "Angular"],
  [/^vite$/, "Vite"],
  [/^react-scripts$/, "Create React App"],
  [/^vue$/, "Vue"],
  [/^svelte$/, "Svelte"],
  [/^react-dom$/, "React"],
];

function readPackage(text: string | undefined): { deps: string[]; ok: boolean } {
  if (!text) return { deps: [], ok: false };
  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    const keys = (v: unknown) => (v && typeof v === "object" ? Object.keys(v as object) : []);
    return { deps: [...keys(json.dependencies), ...keys(json.devDependencies)], ok: true };
  } catch {
    return { deps: [], ok: false };
  }
}

/** 설정 파일에서 앱 id. 예시 값은 비움. */
export function appIdOf(files: Record<string, string>): string {
  const pick = (text: string | undefined, re: RegExp) => (text ? (re.exec(text)?.[1] ?? "") : "");
  const cap = ["capacitor.config.ts", "capacitor.config.js", "capacitor.config.json"].map((p) => pick(files[p], /["']?appId["']?\s*:\s*["']([\w.]+)["']/)).find(Boolean) ?? "";
  const expo = ["app.json", "app.config.ts", "app.config.js"].map((p) => pick(files[p], /["']?(?:package|bundleIdentifier)["']?\s*:\s*["']([\w.]+)["']/)).find(Boolean) ?? "";
  // 엔진 앱은 capacitor.config가 brand.config.ts의 appId를 읽는다.
  const brand = pick(files["brand.config.ts"], /\bappId\s*:\s*["']([\w.]+)["']/);
  const id = cap || expo || brand;
  return /^(com\.example|io\.ionic\.starter)\b/i.test(id) ? "" : id;
}

/** 저장소 진단. */
export function diagnose(input: DiagnoseInput): Diagnosis {
  const paths = input.paths.filter((p) => !SKIP_DIR.test(p));
  const lower = paths.map((p) => p.toLowerCase());
  const pkg = readPackage(input.files["package.json"]);
  const deps = pkg.deps;
  const hasDep = (re: RegExp) => deps.some((d) => re.test(d));
  const hasPath = (re: RegExp) => lower.some((p) => re.test(p));

  const engine = lower.includes("brand.config.ts") && hasPath(/^packages\/core\/src\//);
  const stack: string[] = [];
  for (const [re, name] of WEB_DEPS) if (hasDep(re) && !stack.includes(name)) stack.push(name);
  // React는 다른 웹 틀이 있으면 따로 적지 않는다.
  if (stack.length > 1 && stack.includes("React")) stack.splice(stack.indexOf("React"), 1);
  const htmlFront = hasPath(/(^|\/)(index\.html?|templates\/[^/]+\.html?)$/) || hasPath(/(^|\/)views\/[^/]+\.(erb|ejs|hbs)$/);
  if (stack.length === 0 && lower.includes("manage.py")) stack.push("Django");
  if (stack.length === 0 && lower.includes("gemfile") && hasPath(/^app\/views\//)) stack.push("Rails");
  if (stack.length === 0 && htmlFront) stack.push("HTML");

  let native: NativeKind = "";
  if (hasPath(/^capacitor\.config\.(ts|js|json)$/) || hasDep(/^@capacitor\/core$/)) native = "capacitor";
  else if (hasDep(/^expo$/) || /"expo"\s*:/.test(input.files["app.json"] ?? "")) native = "expo";
  else if (hasDep(/^react-native$/)) native = "react-native";
  else if (lower.includes("pubspec.yaml")) native = "flutter";
  else if (hasPath(/(^|\/)androidmanifest\.xml$/)) native = "android";
  else if (hasPath(/\.xcodeproj\//)) native = "ios";
  const NATIVE_NAME: Record<Exclude<NativeKind, "">, string> = { capacitor: "Capacitor", expo: "Expo", "react-native": "React Native", flutter: "Flutter", android: "Android", ios: "iOS" };
  if (native) stack.push(NATIVE_NAME[native]);

  const codePaths = paths.filter((p) => CODE.test(p) && !CONFIG.test(p) && !/(^|\/)docs?\//i.test(p));
  const web = stack.some((s) => !Object.values(NATIVE_NAME).includes(s)) || htmlFront;
  // 문서: 점으로 시작하는 폴더(.claude·.github)·스토어 문구는 빼고, README → docs/ 순.
  const docRank = (p: string) => (/^readme/i.test(p) ? 0 : /^docs?\//i.test(p) ? 1 : /\//.test(p) ? 3 : 2);
  const docs = paths
    .filter((p) => DOC.test(p) && !/\.(png|jpe?g|gif|svg|webp)$/i.test(p) && !/(^|\/)(license|changelog)/i.test(p) && !/(^|\/)\./.test(p) && !/(^|\/)(fastlane|metadata)\//.test(p))
    .sort((a, b) => docRank(a) - docRank(b))
    .slice(0, 12);

  const stage: RepoStage = native ? "app" : codePaths.length < 3 ? "idea" : web && input.demoUrl ? "web" : "building";

  const has = LAUNCH_MODULES.filter((m) => hasDep(m.deps) || codePaths.some((p) => m.files.test(p))).map((m) => m.id);
  const pwa = hasPath(/(^|\/)(manifest\.(json|webmanifest)|site\.webmanifest)$/) || hasPath(/(^|\/)app\/manifest\.(ts|js)$/) || hasDep(/^(next-pwa|@ducanh2912\/next-pwa|vite-plugin-pwa|@serwist\/)/);
  const privacy = hasPath(/(^|\/)privacy([-_.\/]|$)/) || hasPath(/(^|\/)(개인정보|privacy-policy)/);

  return {
    at: input.now ?? Date.now(),
    sha: input.sha ?? "",
    stage,
    stack,
    native,
    web,
    code: codePaths.length,
    docs,
    has,
    pwa,
    privacy,
    appId: appIdOf(input.files),
    engine,
    agent: hasPath(/^\.github\/workflows\/claude[^/]*\.ya?ml$/),
  };
}

/** 모듈 고르기의 처음 값: 없는 것 중 로그인·알림(거의 모든 앱이 씀). */
export function defaultModules(d: Diagnosis): string[] {
  return ["account", "push"].filter((id) => !d.has.includes(id));
}

/** 진단 단계에 맞는 길(사람이 다른 길을 고를 수도 있음). */
export type LaunchPath = "scaffold" | "modules" | "wrap" | "connect";
export const PATH_OF: Record<RepoStage, LaunchPath> = { idea: "scaffold", building: "modules", web: "wrap", app: "connect" };
export const PATH_LABEL: Record<LaunchPath, string> = { scaffold: "앱 뼈대 만들기", modules: "모듈 추가", wrap: "앱으로 감싸기", connect: "데모·구조도 잇기" };

/** 엔진 저장소 — 워크플로가 ENGINE_TOKEN이 있으면 .engine/에 받아 둔다(agentWorkflow). */
export const ENGINE_REPO = "a20031314-ux/appgongbang-engine";

/** 저장소 이름으로 만든 앱 id 초안(com.<owner>.<name>, 영문 소문자·숫자만). */
export function suggestAppId(repo: string): string {
  const [owner = "app", name = "app"] = repo.split("/");
  const part = (s: string) => {
    const v = s.toLowerCase().replace(/[^a-z0-9]/g, "");
    return /^[a-z]/.test(v) ? v : `a${v || "pp"}`;
  };
  return `com.${part(owner)}.${part(name)}`;
}

type IssueInput = { repo: string; title: string; problem: string; diag: Diagnosis; demoUrl: string; modules: string[] };

const moduleLines = (ids: string[]) =>
  LAUNCH_MODULES.filter((m) => ids.includes(m.id)).map((m) => `- ${m.label} (\`${m.id}\`) — 엔진 ${m.paths.map((p) => `\`${p}\``).join(" · ")}`);

/** 결제 모듈을 고른 이슈에 붙는 줄 — 무엇을 파느냐로 길이 갈림(스토어 정책). */
const PAY_LINES = (ids: string[]) =>
  ids.some((id) => (PAY_MODULES as readonly string[]).includes(id))
    ? [
        "",
        "결제 고르기",
        "- 앱(스토어 빌드) 안에서 파는 **디지털 상품**(구독·포인트·기능 잠금 해제)은 스토어 결제가 필수 → `iap`(RevenueCat — Google Play 결제·App Store 인앱 결제를 한 SDK로, 서버가 RevenueCat REST로 권한 확인).",
        "- **실물·현장 서비스**(수강료·회비·예약 이용권·상품 배송)와 웹 결제 → `pay`(PG — 국내는 포트원 V2 + 토스페이먼츠 등 채널, 해외는 Stripe). 서버가 결제사에서 금액·상태를 다시 확인한 뒤에만 결제됨.",
        "- 문서·코드로 무엇을 파는지 보고 필요한 쪽만 붙인다. 파는 게 없으면 결제는 붙이지 않고 PR 설명에 그렇게 적는다.",
        "- 처음엔 **테스트 모드**로만: 포트원 테스트 채널 키 · Stripe `sk_test_` · RevenueCat Test Store 키(`test_…`). 실제 키는 넣지 않는다.",
        "- 결제 화면 옆에 이용약관(환불 규정 포함)·개인정보 처리방침 링크(PG 가입 심사와 스토어 심사가 본다), 앱 안 결제가 있으면 \"구매 복원\" 버튼.",
      ]
    : [];

const SHELL_LINES = (input: IssueInput) => {
  const appId = input.diag.appId || suggestAppId(input.repo);
  return [
    `- Capacitor: \`capacitor.config.ts\`(appId \`${appId}\` — 스토어에 올리면 못 바꿈, appName \`${input.title}\`), \`npx cap add android\`·\`npx cap add ios\`로 만든 \`android/\`·\`ios/\`도 커밋.`,
    "- PWA: `manifest.webmanifest`(이름·색·아이콘 192·512px)와 아이콘 파일.",
    input.diag.privacy ? "" : "- 개인정보 처리방침 페이지 `/privacy`(모으는 정보·보관 기간·지우는 법 — 스토어 등록에 필요).",
  ].filter(Boolean);
};

const COMMON_TAIL = [
  "",
  "올리는 법",
  "- 브랜치 하나, PR 하나. 빌드·테스트가 있으면 돌리고 PR 설명에 결과를 적는다.",
  "- `.engine/`(엔진 사본)은 커밋하지 않는다.",
  "- 비밀 값은 넣지 않는다. 새로 필요한 환경 변수는 `.env.example`에 이름만.",
];

/** @claude 이슈(제목·본문). 본문 첫 줄이 @claude라 Claude Code Action이 받는다. */
export function launchIssue(path: Exclude<LaunchPath, "connect">, input: IssueInput): { title: string; body: string } {
  const mark = `<!-- mole-launch:${path} -->`;
  if (path === "scaffold") {
    const docs = input.diag.docs.length ? input.diag.docs.map((d) => `\`${d}\``).join(" · ") : "README";
    return {
      title: `앱 뼈대 만들기 — ${input.title}`,
      body: [
        `@claude 이 저장소의 문서(${docs})를 읽고 출시할 수 있는 앱 뼈대를 만들어 PR로 올려 줘.`,
        mark,
        "",
        `서비스: ${input.title}${input.problem ? ` — ${input.problem.trim().slice(0, 300)}` : ""}`,
        "",
        "바탕",
        `- \`.engine/\`(${ENGINE_REPO})이 있으면 그 코드를 저장소 루트로 옮겨 쓰고, \`brand.config.ts\`(이름·앱 id·켤 모듈)·\`src/brand.css\`(색)만 이 서비스에 맞게 바꾼다. 엔진 README·AGENTS.md 규칙을 따른다.`,
        "- 없으면 Next.js(App Router) + TypeScript + Tailwind로 `src/app` · `src/components` · `src/lib` 구조를 새로 만든다.",
        "- 화면은 문서에 나온 것만. 문서에 없는 기능을 지어내지 않는다. 데모용 가짜 데이터는 씨앗 스크립트로.",
        "",
        "켤 모듈",
        ...(input.modules.length ? moduleLines(input.modules) : ["- (문서를 보고 필요한 것만)"]),
        ...PAY_LINES(input.modules),
        "",
        "앱 껍데기",
        ...SHELL_LINES(input),
        "- README에 실행·Vercel 배포 방법.",
        ...COMMON_TAIL,
      ].join("\n"),
    };
  }
  if (path === "modules") {
    return {
      title: `모듈 추가 — ${LAUNCH_MODULES.filter((m) => input.modules.includes(m.id)).map((m) => m.label).join(" · ") || "선택"}`,
      body: [
        "@claude 지금 있는 코드는 그대로 두고, 아래 모듈을 이 앱에 붙여 PR로 올려 줘.",
        mark,
        "",
        `기술: ${input.diag.stack.join(" · ") || "(코드를 보고 판단)"}`,
        `이미 있는 것: ${LAUNCH_MODULES.filter((m) => input.diag.has.includes(m.id)).map((m) => m.label).join(" · ") || "없음"}`,
        "",
        "붙일 모듈",
        ...moduleLines(input.modules),
        ...PAY_LINES(input.modules),
        "",
        "방법",
        `- \`.engine/\`(${ENGINE_REPO})이 있으면 위 경로의 코드를 이 저장소 구조·기술에 맞게 옮긴다(저장소·인증 방식이 다르면 이 앱 쪽에 맞춘다). 없으면 같은 기능을 이 앱의 방식으로 만든다.`,
        "- 이미 있는 화면·API의 이름과 경로를 바꾸지 않는다. 새 화면은 이 앱의 탭·메뉴에 이어 붙인다.",
        ...COMMON_TAIL,
      ].join("\n"),
    };
  }
  return {
    title: `앱으로 감싸기 — ${input.title}`,
    body: [
      `@claude 이 웹 서비스(${input.demoUrl || "배포 주소"})를 앱으로 감싸 PR로 올려 줘. 웹 코드는 바꾸지 않는다.`,
      mark,
      "",
      `기술: ${input.diag.stack.join(" · ") || "(코드를 보고 판단)"}`,
      "",
      "할 것",
      `- 원격 껍데기: \`server.url\` = \`${input.demoUrl || "배포 주소"}\`, \`webDir\`에는 연결이 끊겼을 때 보일 작은 페이지 하나.`,
      ...SHELL_LINES(input),
      "- 안드로이드 뒤로 가기 = 웹 뒤로 가기, 바깥 링크는 시스템 브라우저로.",
      "- `package.json` 스크립트 `cap:sync`·`cap:android`·`cap:ios`, README에 빌드 방법.",
      ...COMMON_TAIL,
    ].join("\n"),
  };
}

/** 체크리스트 한 줄. by: auto = 서비스가 알아서 · claude = @claude 이슈로 · you = 사람 계정이 필요. */
export type CheckState = "done" | "todo";
export type CheckItem = {
  id: string;
  label: string;
  state: CheckState;
  by: "auto" | "claude" | "you";
  link: string;
  path: LaunchPath | null;
  /** 파는 게 없는 앱은 없어도 출시할 수 있음(결제) — 진행 수에서 남은 것으로 세지 않음. */
  optional?: boolean;
  /** 이 줄의 길을 열 때 같이 고를 모듈(결제 → pay·iap). */
  modules?: string[];
};

type ChecklistInput = {
  repo: string;
  repoOk: boolean;
  demoUrl: string;
  hasStructure: boolean;
  diag: Diagnosis | null;
  /** 키 패널 요약(lib/server/roomKeys.ts keysSummary) — 없으면 키 줄을 "남음"으로. known = Vercel·GitHub 중 하나라도 연결해 확인함. */
  keys?: { todo: number; total: number; known: boolean } | null;
};

/** 출시 체크리스트 — 진단과 방 상태로 자동 판단. */
export function launchChecklist(input: ChecklistInput): CheckItem[] {
  const d = input.diag;
  const gh = `https://github.com/${input.repo}`;
  const item = (id: string, label: string, done: boolean, by: CheckItem["by"], link = "", path: LaunchPath | null = null): CheckItem => ({ id, label, state: done ? "done" : "todo", by, link, path: done ? null : path });
  const hasApp = Boolean(d && d.stage !== "idea");
  return [
    item("repo", "저장소", input.repoOk, "auto"),
    item("code", "앱 코드", hasApp, "claude", "", "scaffold"),
    item("login", "로그인", Boolean(d?.has.includes("account")), "claude", "", hasApp ? "modules" : "scaffold"),
    { ...item("pay", "결제", hasPayment(d), "claude", "", hasApp ? "modules" : "scaffold"), optional: true, modules: [...PAY_MODULES] },
    ...(hasPayment(d) ? [item("payKeys", "결제사 가입·테스트 키", false, "you", d?.has.includes("iap") ? PAY_CONSOLE.iap : PAY_CONSOLE.pay)] : []),
    item("deploy", "배포(데모)", Boolean(input.demoUrl), "you", `https://vercel.com/new/import?s=${encodeURIComponent(gh)}`),
    item("keys", "API 키", Boolean(input.keys && input.keys.known && input.keys.todo === 0), "you"),
    item("structure", "구조도", input.hasStructure, "auto"),
    item("shell", "앱 껍데기", Boolean(d?.native), "claude", "", hasApp ? "wrap" : "scaffold"),
    item("appId", "앱 id", Boolean(d?.appId), "claude", "", hasApp ? "wrap" : "scaffold"),
    item("icon", "아이콘·manifest", Boolean(d && (d.pwa || d.native)), "claude", "", hasApp ? "wrap" : "scaffold"),
    item("privacy", "개인정보 처리방침", Boolean(d?.privacy), "claude", "", hasApp ? "wrap" : "scaffold"),
    item("store", "스토어 등록", false, "you", "https://play.google.com/console"),
  ];
}

/** 끝난 수 / 전체 — 선택 줄(결제)은 끝났을 때만 셈. */
export function checklistProgress(items: CheckItem[]): { done: number; total: number } {
  const counted = items.filter((i) => !i.optional || i.state === "done");
  return { done: counted.filter((i) => i.state === "done").length, total: counted.length };
}

/** 지금 단계 — 진단 뒤에 데모 주소가 생긴 웹 프로젝트는 웹만으로(서버 진단을 다시 기다리지 않음). */
export function stageNow(d: Diagnosis, demoUrl: string): RepoStage {
  if (d.stage === "building" && d.web && demoUrl) return "web";
  if (d.stage === "web" && !demoUrl) return "building";
  return d.stage;
}
