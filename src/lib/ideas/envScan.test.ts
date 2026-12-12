import { test } from "node:test";
import assert from "node:assert/strict";
import { entryError, keyInfo, keyRows, keysSummary, pickScanFiles, scanKind, scanText } from "./envScan.ts";

test("찾는 곳: 코드·워크플로·.env.example — 실제 값이 든 .env와 node_modules·테스트는 안 읽음", () => {
  assert.equal(scanKind("src/lib/pay.ts"), "code");
  assert.equal(scanKind(".github/workflows/claude.yml"), "workflow");
  assert.equal(scanKind(".env.example"), "example");
  assert.equal(scanKind("apps/web/.env.local.example"), "example");
  assert.equal(scanKind(".env"), null);
  assert.equal(scanKind(".env.local"), null);
  assert.equal(scanKind("node_modules/x/index.js"), null);
  assert.equal(scanKind("src/a.test.ts"), null);
  assert.equal(scanKind("src/big.js", 900_000), null);
  const picked = pickScanFiles([{ path: "src/components/A.tsx" }, { path: ".env.example" }, { path: "README.md" }, { path: "src/app/api/pay/route.ts" }]);
  assert.deepEqual(picked.map((p) => p.path), [".env.example", "src/app/api/pay/route.ts", "src/components/A.tsx"]);
});

test("코드 모양: JS 여러 꼴·구조 분해·Python·Go·Dart·PHP, 플랫폼 값은 뺌", () => {
  const js = [
    "const a = process.env.PORTONE_API_SECRET;",
    'const b = process.env["KAKAO_REST_KEY"] ?? "";',
    "const url = import.meta.env.VITE_SUPABASE_URL;",
    "if (process.env.NODE_ENV === 'production') {}",
    "const {",
    "  STRIPE_SECRET_KEY,",
    "  RESEND_API_KEY: resend = '',",
    "} = process.env;",
  ].join("\n");
  const hits = scanText("src/lib/keys.ts", js);
  assert.deepEqual([...new Set(hits.map((h) => h.name))].sort(), ["KAKAO_REST_KEY", "PORTONE_API_SECRET", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "VITE_SUPABASE_URL"]);
  assert.equal(hits.find((h) => h.name === "KAKAO_REST_KEY")?.line, 2);
  assert.equal(hits.find((h) => h.name === "STRIPE_SECRET_KEY")?.line, 5);
  assert.deepEqual(scanText("app/main.py", 'k = os.environ["OPENAI_API_KEY"]\ns = os.getenv("SENTRY_DSN")').map((h) => h.name), ["OPENAI_API_KEY", "SENTRY_DSN"]);
  assert.deepEqual(scanText("main.go", 'key := os.Getenv("TWILIO_AUTH_TOKEN")').map((h) => h.name), ["TWILIO_AUTH_TOKEN"]);
  assert.deepEqual(scanText("lib/main.dart", "const k = String.fromEnvironment('NAVER_CLIENT_ID');").map((h) => h.name), ["NAVER_CLIENT_ID"]);
  assert.deepEqual(scanText("config/app.php", "'key' => env('APP_KEY'),").map((h) => h.name), ["APP_KEY"]);
  // env('X')는 PHP에서만 — JS의 흔한 함수 이름은 키로 보지 않는다.
  assert.deepEqual(scanText("src/a.ts", "env('NOT_A_KEY')"), []);
});

test("워크플로는 secrets만(GITHUB_TOKEN 빼고), 예시는 X= 줄만(주석 빼고)", () => {
  const yml = "env:\n  ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}\n  T: ${{ secrets.GITHUB_TOKEN }}\n  V: ${{ vars.REGION }}";
  const w = scanText(".github/workflows/ci.yml", yml);
  assert.deepEqual(w.map((h) => [h.name, h.from, h.line]), [["ANTHROPIC_API_KEY", "workflow", 2]]);
  const ex = scanText(".env.example", "# 결제\nPORTONE_STORE_ID=\n# OLD_KEY=\nexport AUTH_SECRET=change-me\n");
  assert.deepEqual(ex.map((h) => h.name), ["PORTONE_STORE_ID", "AUTH_SECRET"]);
});

test("서비스 알아보기: 엔진 명세 → 이름 앞부분 표 · 자동 생성·공개·설정값", () => {
  const anthropic = keyInfo("ANTHROPIC_API_KEY");
  assert.equal(anthropic.service, "Anthropic");
  assert.match(anthropic.url, /^https:\/\/console\.anthropic\.com/);
  assert.equal(keyInfo("PORTONE_API_SECRET").service, "포트원");
  assert.equal(keyInfo("NEXT_PUBLIC_KAKAO_JS_KEY").service, "카카오");
  assert.equal(keyInfo("NEXT_PUBLIC_KAKAO_JS_KEY").kind, "public");
  assert.equal(keyInfo("NEXTAUTH_SECRET").kind, "generated");
  assert.equal(keyInfo("NEXTAUTH_SECRET").generateBytes, 32);
  assert.equal(keyInfo("SITE_URL").kind, "setting");
  assert.equal(keyInfo("SOMETHING_TOKEN").kind, "secret");
  // 엔진 명세에 있는 자동 생성 키(바이트 수까지).
  assert.equal(keyInfo("KEYS_SECRET").kind, "generated");
});

test("화면 줄: 넣을 곳(코드 → Vercel, 워크플로 → GitHub) · 들어 있나 · 넣을 것 먼저", () => {
  const hits = [
    ...scanText("src/pay.ts", "process.env.STRIPE_SECRET_KEY\nprocess.env.SITE_URL"),
    ...scanText(".github/workflows/claude.yml", "k: ${{ secrets.ANTHROPIC_API_KEY }}"),
    ...scanText("src/ai.ts", "process.env.ANTHROPIC_API_KEY"),
  ];
  const unknown = keyRows(hits, { vercel: null, github: null });
  assert.ok(unknown.every((r) => !r.todo));
  assert.equal(keysSummary(unknown).known, false);
  const rows = keyRows(hits, { vercel: new Set(["ANTHROPIC_API_KEY"]), github: new Set() });
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(by.ANTHROPIC_API_KEY.toVercel, true);
  assert.equal(by.ANTHROPIC_API_KEY.toGithub, true);
  assert.equal(by.ANTHROPIC_API_KEY.vercel, "set");
  assert.equal(by.ANTHROPIC_API_KEY.github, "missing");
  assert.equal(by.ANTHROPIC_API_KEY.todo, true);
  assert.equal(by.STRIPE_SECRET_KEY.toGithub, false);
  assert.equal(by.STRIPE_SECRET_KEY.todo, true);
  assert.equal(by.STRIPE_SECRET_KEY.where[0].path, "src/pay.ts");
  assert.equal(by.SITE_URL.kind, "setting");
  assert.equal(rows[0].service, "Anthropic"); // 넣을 것 먼저, 그 안에서 서비스 이름 순
  assert.deepEqual(keysSummary(rows), { todo: 2, total: 2, known: true });
});

test("넣을 값 검사", () => {
  const both = { vercel: true, github: true };
  assert.equal(entryError("STRIPE_SECRET_KEY", "sk_test_1", { vercel: true, github: false }), "");
  assert.equal(entryError("bad name", "x", both), "BAD_NAME");
  assert.equal(entryError("A_KEY", "   ", both), "EMPTY");
  assert.equal(entryError("A_KEY", "x", { vercel: false, github: false }), "NO_DEST");
  assert.equal(entryError("GITHUB_PAT", "x", both), "GITHUB_RESERVED");
});

test("도구 스크립트의 키는 찾되 넣을 곳은 안 고름, 점 폴더는 안 봄, 모델 이름은 설정값", () => {
  assert.equal(scanKind("scripts/seed.mjs"), "script");
  assert.equal(scanKind(".claude/hooks/hub.mjs"), null);
  const rows = keyRows([...scanText("scripts/seed.mjs", "process.env.SEED_TOKEN"), ...scanText("src/a.ts", "process.env.OPENAI_MODEL")], { vercel: new Set(), github: new Set() });
  const seed = rows.find((r) => r.name === "SEED_TOKEN")!;
  assert.equal(seed.toVercel, false);
  assert.equal(seed.todo, false);
  assert.equal(rows.at(-1)?.name, "SEED_TOKEN");
  assert.equal(keyInfo("OPENAI_MODEL").kind, "setting");
  assert.equal(keyInfo("OPENAI_MODEL").service, "OpenAI");
  assert.equal(keyInfo("SUPABASE_URL").kind, "secret");
});
