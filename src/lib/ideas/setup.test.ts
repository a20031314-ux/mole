import { test } from "node:test";
import assert from "node:assert/strict";
import { agentWorkflow, agentsMd, cleanSetupPatch, currentStep, emptySetup, githubLinks, isProductionDeploy, setupState, showSetup, suggestStructureUrl } from "./setup.ts";

const base = { setup: emptySetup(), repo: "", demoUrl: "", structureUrl: "", hasStructure: false };

test("시작 단계: 앞에서부터 처음 안 끝난 단계, 웹훅을 받아야 저장소가 끝남", () => {
  assert.equal(currentStep(base), "agent");
  const agent = { ...base, setup: { ...base.setup, agent: "claude" as const } };
  assert.equal(currentStep(agent), "repo");
  assert.equal(currentStep({ ...agent, repo: "gachi/app" }), "repo");
  const hooked = { ...agent, repo: "gachi/app", setup: { ...agent.setup, hookAt: 1 } };
  assert.equal(currentStep(hooked), "demo");
  assert.equal(currentStep({ ...hooked, demoUrl: "https://app.vercel.app" }), "structure");
  // 주소만 적고 못 가져왔으면 아직
  assert.equal(setupState({ ...hooked, structureUrl: "https://raw.githubusercontent.com/a/b/HEAD/x.json" }).structure, false);
  assert.equal(currentStep({ ...hooked, demoUrl: "x", structureUrl: "y", hasStructure: true }), null);
});

test("시작 카드: 접었거나, 데모·구조도가 이미 있는 방은 안 보임", () => {
  assert.equal(showSetup(base), true);
  assert.equal(showSetup({ ...base, setup: { ...base.setup, skip: true } }), false);
  assert.equal(showSetup({ ...base, demoUrl: "self", structureUrl: "self", hasStructure: true }), false);
  assert.equal(showSetup({ ...base, demoUrl: "self" }), true);
});

test("설정 고치기: 아는 값만", () => {
  assert.deepEqual(cleanSetupPatch({ agent: "claude", model: "claude-opus-5-5", skip: true }), { agent: "claude", model: "claude-opus-5-5", skip: true });
  assert.deepEqual(cleanSetupPatch({ agent: "gpt", model: "x", skip: "yes", hookAt: 5 }), {});
});

test("운영 배포: Vercel environment Production 또는 production_environment", () => {
  assert.equal(isProductionDeploy({ environment: "Production" }), true);
  assert.equal(isProductionDeploy({ environment: "Preview" }), false);
  assert.equal(isProductionDeploy({ production_environment: true, environment: "web" }), true);
  assert.equal(isProductionDeploy({}, "production"), true);
  assert.equal(isProductionDeploy(undefined), false);
});

test("저장소에 넣을 글: 워크플로에 모델·키, AGENTS.md에 영역 경로", () => {
  const yml = agentWorkflow("claude-opus-5-5", "api");
  assert.ok(yml.includes("anthropics/claude-code-action@v1"));
  assert.ok(yml.includes("--model claude-opus-5-5"));
  assert.ok(yml.includes("anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}"));
  // 기본은 구독 토큰(claude setup-token)
  const sub = agentWorkflow("claude-sonnet-5-5");
  assert.ok(sub.includes("claude_code_oauth_token: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}"));
  assert.ok(!sub.includes("ANTHROPIC_API_KEY"));
  assert.deepEqual(cleanSetupPatch({ auth: "api" }), { auth: "api" });
  assert.deepEqual(cleanSetupPatch({ auth: "x" }), {});
  assert.ok(yml.includes("secrets.ANTHROPIC_API_KEY"));
  // 엔진 사본은 ENGINE_TOKEN이 있을 때만 .engine/에
  assert.ok(yml.includes("repository: a20031314-ux/appgongbang-engine"));
  assert.ok(yml.includes("path: .engine"));
  const md = agentsMd({ title: "학식 혼잡도", problem: "줄이 너무 길다", roles: [{ id: "fe", name: "프론트" }, { id: "be", name: "서버" }], paths: { fe: ["/src/app/"] } });
  assert.ok(md.startsWith("# 학식 혼잡도"));
  assert.ok(md.includes("- 프론트: /src/app/"));
  assert.ok(md.includes("- 서버\n"));
  assert.equal(suggestStructureUrl("gachi/app"), "https://raw.githubusercontent.com/gachi/app/HEAD/public/structure.json");
  assert.equal(githubLinks("gachi/app").hooks, "https://github.com/gachi/app/settings/hooks/new");
});
