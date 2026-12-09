import { isPlanShareToken } from '@shared/share/PlanShareLink';
import { isRecord } from '@shared/util/TypeGuard';

/** 로그인(웹은 페이지 이동)을 거친 뒤 같은 탭에서 수정 링크를 다시 열기 위한 표지 (sessionStorage — 탭 단위) */
export const PLAN_SHARE_PENDING_STORAGE_KEY = 'trail-studio.plan-share-pending.v1';

/** 표지 유효 시간 (ms) — 이보다 오래된 표지는 버린다 */
export const PLAN_SHARE_PENDING_MAX_AGE_MS = 10 * 60 * 1000;

/** 표지 저장소 (브라우저: sessionStorage) */
export interface PlanSharePendingStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

/** 탭 단위 표지 저장소 (브라우저가 아니거나 쓸 수 없으면 null) */
export const readPlanSharePendingStorage = (): PlanSharePendingStorage | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

/** 수정 링크 토큰을 저장 시각과 함께 남긴다 (저장소를 쓸 수 없으면 조용히 넘어간다 — 로그인 뒤 링크를 다시 열어야 한다) */
export const savePlanSharePending = (
  storage: PlanSharePendingStorage | null,
  token: string,
  now: number,
): void => {
  try {
    storage?.setItem(PLAN_SHARE_PENDING_STORAGE_KEY, JSON.stringify({ token, savedAt: now }));
  } catch {
    // 저장소를 쓸 수 없다
  }
};

/** 표지를 지운다 (로그인 창을 닫음·다른 계획을 엶·로그인 완료) */
export const discardPlanSharePending = (storage: PlanSharePendingStorage | null): void => {
  try {
    storage?.removeItem(PLAN_SHARE_PENDING_STORAGE_KEY);
  } catch {
    // 저장소를 쓸 수 없다
  }
};

/** 저장된 표지 값을 해석한다. 형식이 틀렸거나 유효 시간이 지났으면 null */
const readPendingToken = (raw: string | null, now: number): string | null => {
  if (raw === null) {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(parsed) || !isPlanShareToken(parsed.token) || typeof parsed.savedAt !== 'number') {
    return null;
  }

  const age = now - parsed.savedAt;

  return age >= 0 && age <= PLAN_SHARE_PENDING_MAX_AGE_MS ? parsed.token : null;
};

/** 표지를 꺼낸다 (한 번만 — 꺼내면 지운다). 없거나 형식이 틀렸거나 10분이 지났으면 null */
export const takePlanSharePending = (storage: PlanSharePendingStorage | null, now: number): string | null => {
  let raw: string | null;

  try {
    raw = storage?.getItem(PLAN_SHARE_PENDING_STORAGE_KEY) ?? null;
    storage?.removeItem(PLAN_SHARE_PENDING_STORAGE_KEY);
  } catch {
    return null;
  }

  return readPendingToken(raw, now);
};
