import { createSign } from "node:crypto";

/**
 * mole이 맡는 저장소 — GitHub 계정이 없어도 프로젝트 저장소를 쓰게, 서비스의 GitHub 조직(GITHUB_APP_ORG)에
 * 저장소를 만들고 GitHub App 설치 토큰으로 읽고 쓴다. 사람은 mole 로그인만 있으면 된다.
 *
 * 환경 변수(운영자가 한 번):
 *   GITHUB_APP_ID           GitHub App id
 *   GITHUB_APP_PRIVATE_KEY  그 앱의 비밀 키(PEM, 줄바꿈은 \n으로 적어도 됨)
 *   GITHUB_APP_ORG          저장소를 둘 조직(앱을 이 조직에 설치 — 권한 Administration·Contents·Pull requests 쓰기)
 * 하나라도 없으면 "mole에 저장소 만들기"가 숨고 내 GitHub 저장소만 잇는다.
 */

const API = "https://api.github.com";

export function hostingReady(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.GITHUB_APP_ID?.trim() && env.GITHUB_APP_PRIVATE_KEY?.trim() && env.GITHUB_APP_ORG?.trim());
}

export function hostOrg(env: Record<string, string | undefined> = process.env): string {
  return env.GITHUB_APP_ORG?.trim() ?? "";
}

/** 이 저장소가 mole이 맡은 것인가(조직 이름으로). */
export function isHosted(repo: string, env: Record<string, string | undefined> = process.env): boolean {
  const org = hostOrg(env);
  return Boolean(org && hostingReady(env) && repo.toLowerCase().startsWith(`${org.toLowerCase()}/`));
}

function appJwt(env: Record<string, string | undefined>): string {
  const now = Math.floor(Date.now() / 1000);
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iat: now - 60, exp: now + 540, iss: env.GITHUB_APP_ID?.trim() })}`;
  const key = (env.GITHUB_APP_PRIVATE_KEY ?? "").replace(/\\n/g, "\n");
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key).toString("base64url");
  return `${unsigned}.${signature}`;
}

export type GithubResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

export async function githubCall<T>(token: string, path: string, init: { method?: string; body?: unknown; bearer?: boolean } = {}): Promise<GithubResult<T>> {
  try {
    const res = await fetch(`${API}${path}`, {
      method: init.method ?? "GET",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `${init.bearer ? "Bearer" : "token"} ${token}`,
        "x-github-api-version": "2022-11-28",
        "user-agent": "mole-agent",
        ...(init.body ? { "content-type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    if (!res.ok) {
      let message = text.slice(0, 200);
      try {
        message = (JSON.parse(text) as { message?: string }).message ?? message;
      } catch {}
      return { ok: false, status: res.status, error: message };
    }
    return { ok: true, value: (text ? JSON.parse(text) : null) as T };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : "network" };
  }
}

let cached: { token: string; until: number } | null = null;

/** 조직 설치 토큰(1시간 — 5분 남기고 새로). */
export async function hostToken(env: Record<string, string | undefined> = process.env): Promise<string | null> {
  if (!hostingReady(env)) return null;
  if (cached && cached.until > Date.now()) return cached.token;
  let jwt: string;
  try {
    jwt = appJwt(env);
  } catch (error) {
    console.error("[githubApp] GITHUB_APP_PRIVATE_KEY를 읽지 못함", error instanceof Error ? error.message : error);
    return null;
  }
  const install = await githubCall<{ id: number }>(jwt, `/orgs/${encodeURIComponent(hostOrg(env))}/installation`, { bearer: true });
  if (!install.ok) {
    console.error("[githubApp] installation", install.status, install.error);
    return null;
  }
  const minted = await githubCall<{ token: string; expires_at: string }>(jwt, `/app/installations/${install.value.id}/access_tokens`, { method: "POST", bearer: true });
  if (!minted.ok) {
    console.error("[githubApp] token", minted.status, minted.error);
    return null;
  }
  cached = { token: minted.value.token, until: Date.parse(minted.value.expires_at) - 5 * 60_000 };
  return cached.token;
}

/** 조직에 비공개 저장소를 만든다(첫 커밋 README 포함). 같은 이름이 이미 있으면 그것을 쓴다. */
export async function createHostedRepo(name: string, description: string): Promise<GithubResult<string>> {
  const token = await hostToken();
  if (!token) return { ok: false, status: 0, error: "HOSTING_OFF" };
  const org = hostOrg();
  const made = await githubCall<{ full_name: string }>(token, `/orgs/${encodeURIComponent(org)}/repos`, {
    method: "POST",
    body: { name, description: description.slice(0, 300), private: true, auto_init: true },
  });
  if (made.ok) return { ok: true, value: made.value.full_name };
  if (made.status === 422) {
    const existing = await githubCall<{ full_name: string }>(token, `/repos/${org}/${name}`);
    if (existing.ok) return { ok: true, value: existing.value.full_name };
  }
  return made;
}

/** 맡은 저장소를 사람의 GitHub 계정으로 넘긴다(받는 사람이 GitHub에서 수락하면 옮겨짐). */
export async function transferHostedRepo(repo: string, newOwner: string): Promise<GithubResult<true>> {
  const token = await hostToken();
  if (!token) return { ok: false, status: 0, error: "HOSTING_OFF" };
  const moved = await githubCall<unknown>(token, `/repos/${repo}/transfer`, { method: "POST", body: { new_owner: newOwner } });
  return moved.ok ? { ok: true, value: true } : moved;
}

/** 작업 브랜치 → 기본 브랜치 PR. 이미 열린 것이 있으면 그것. */
export async function openPull(token: string, repo: string, branch: string, title: string, body: string): Promise<GithubResult<{ number: number; url: string }>> {
  const info = await githubCall<{ default_branch: string; owner: { login: string } }>(token, `/repos/${repo}`);
  if (!info.ok) return info;
  const made = await githubCall<{ number: number; html_url: string }>(token, `/repos/${repo}/pulls`, {
    method: "POST",
    body: { title, body, head: branch, base: info.value.default_branch },
  });
  if (made.ok) return { ok: true, value: { number: made.value.number, url: made.value.html_url } };
  if (made.status === 422) {
    const open = await githubCall<{ number: number; html_url: string }[]>(token, `/repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${info.value.owner.login}:${branch}`)}`);
    if (open.ok && open.value[0]) return { ok: true, value: { number: open.value[0].number, url: open.value[0].html_url } };
  }
  return made;
}

/** 내 토큰으로 이 저장소에 쓸 수 있나. */
export async function canPush(token: string, repo: string): Promise<boolean> {
  const info = await githubCall<{ permissions?: { push?: boolean } }>(token, `/repos/${repo}`);
  return Boolean(info.ok && info.value.permissions?.push);
}
