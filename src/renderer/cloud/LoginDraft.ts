import type { RoutePlan } from '@shared/model/RoutePlan';
import { isRecord } from '@shared/util/TypeGuard';
import { validateRoutePlan } from '@shared/validation/InputValidator';

/** 웹 소셜 로그인(페이지 이동)을 거친 뒤 같은 탭에서 그리던 경로를 다시 열기 위한 보관본 (sessionStorage — 탭 단위) */
export const LOGIN_DRAFT_STORAGE_KEY = 'trail-studio.login-draft.v1';

/** 보관본 유효 시간 (ms) — 이보다 오래된 보관본은 버린다 */
export const LOGIN_DRAFT_MAX_AGE_MS = 30 * 60 * 1000;

/** 보관본 저장소 (브라우저: sessionStorage) */
export interface LoginDraftStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

/** 로그인 전에 열려 있던 경로 */
export interface LoginDraft {
  /** 경로 (id·createdAt·updatedAt은 보관용 값이라 다시 열 때 쓰지 않는다) */
  plan: RoutePlan;
  /** 인기 코스를 열어 둔 상태였으면 그 id (F33). 아니면 null */
  featuredCourseId: string | null;
}

/** 탭 단위 보관본 저장소 (브라우저가 아니거나 쓸 수 없으면 null) */
export const readLoginDraftStorage = (): LoginDraftStorage | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

/** 경로를 저장 시각과 함께 남긴다. 남겼으면 true (저장소를 쓸 수 없거나 용량을 넘으면 false — 로그인은 그대로 진행한다) */
export const saveLoginDraft = (storage: LoginDraftStorage | null, draft: LoginDraft, now: number): boolean => {
  if (storage === null) {
    return false;
  }

  try {
    storage.setItem(LOGIN_DRAFT_STORAGE_KEY, JSON.stringify({ ...draft, savedAt: now }));

    return true;
  } catch {
    return false;
  }
};

/** 보관본을 지운다 (로그인 창을 닫음·로그인 취소·페이지 이동 없이 로그인됨) */
export const discardLoginDraft = (storage: LoginDraftStorage | null): void => {
  try {
    storage?.removeItem(LOGIN_DRAFT_STORAGE_KEY);
  } catch {
    // 저장소를 쓸 수 없다
  }
};

/** 저장된 보관본 값을 해석한다. 형식이 틀렸거나 유효 시간이 지났으면 null */
const readDraft = (raw: string | null, now: number): LoginDraft | null => {
  if (raw === null) {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(parsed) || typeof parsed.savedAt !== 'number') {
    return null;
  }

  const age = now - parsed.savedAt;

  if (age < 0 || age > LOGIN_DRAFT_MAX_AGE_MS) {
    return null;
  }

  const { featuredCourseId } = parsed;

  if (featuredCourseId !== null && typeof featuredCourseId !== 'string') {
    return null;
  }

  try {
    const plan = validateRoutePlan(parsed.plan);

    return plan.path.length >= 2 && plan.waypoints.length >= 2 ? { plan, featuredCourseId } : null;
  } catch {
    return null;
  }
};

/** 보관본을 꺼낸다 (한 번만 — 꺼내면 지운다). 없거나 형식이 틀렸거나 30분이 지났으면 null */
export const takeLoginDraft = (storage: LoginDraftStorage | null, now: number): LoginDraft | null => {
  let raw: string | null;

  try {
    raw = storage?.getItem(LOGIN_DRAFT_STORAGE_KEY) ?? null;
    storage?.removeItem(LOGIN_DRAFT_STORAGE_KEY);
  } catch {
    return null;
  }

  return readDraft(raw, now);
};
