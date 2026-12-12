/**
 * 모듈 — 가게가 켜고 끄는 기능 묶음. 앱이 자기 모듈 목록(ModuleDef[])을 만들고,
 * 가게 설정(tenantStore.TenantRecord.modules)과 앱 기본값을 합쳐 최종 켬/끔을 정한다.
 *
 * 카탈로그 시트의 "모듈"과 같은 단위다. 요금 방식(billing)은 운영자 화면·결제가 읽는다.
 */
export type ModuleBilling = "included" | "monthly" | "usage";

export type ModuleDef = {
  id: string;
  /** 운영자·관리자 화면에 보일 이름. */
  label: string;
  /** 이 모듈로 할 수 있는 일 한 줄(조합 화면 카드). */
  summary?: string;
  /** 이 모듈이 켜지려면 같이 켜져 있어야 하는 모듈. */
  requires?: string[];
  billing: ModuleBilling;
  /**
   * 이 모듈이 쓰는 환경 변수 이름(키 명세 core/keys.ts·앱 keys에 있는 것). 모듈을 고르면 키 시트에 이 키들이 나온다.
   * 모듈에 안 묶인 키는 모든 앱의 기본. 이름이 명세에 없으면 테스트가 실패한다(src/lib/keys/keys.test.ts).
   */
  keys?: readonly string[];
  /**
   * 웹에서만 — 앱(Capacitor) 빌드에서는 탭을 숨기고 웹 주소로 쓴다(자금·결제처럼 스토어 심사·결제 규칙에 걸리는 것).
   * 가게 설정에서 켜져 있는 건 그대로(서버·API는 같다). 앱 화면이 isWebOnly로 거른다.
   */
  webOnly?: boolean;
};

/** 앱(네이티브)에서 숨길 모듈인가. */
export function isWebOnly(modules: readonly ModuleDef[], id: string): boolean {
  return modules.some((m) => m.id === id && m.webOnly === true);
}

/**
 * 앱 기본값 위에 가게 설정을 덮고, 필요한 모듈이 꺼져 있으면 같이 끈다.
 * 목록에 없는 id는 버린다(가게 설정에 옛 모듈이 남아 있어도 켜지지 않게).
 */
export function resolveModules(
  defs: readonly ModuleDef[],
  defaults: Record<string, boolean>,
  tenant: Record<string, boolean> | undefined,
): Record<string, boolean> {
  const on: Record<string, boolean> = {};
  for (const def of defs) on[def.id] = tenant?.[def.id] ?? defaults[def.id] ?? false;
  // requires가 사슬로 이어질 수 있어서 바뀌는 게 없을 때까지.
  let changed = true;
  while (changed) {
    changed = false;
    for (const def of defs) {
      if (on[def.id] && def.requires?.some((need) => !on[need])) {
        on[def.id] = false;
        changed = true;
      }
    }
  }
  return on;
}
