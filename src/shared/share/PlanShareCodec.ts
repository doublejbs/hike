import type { RoutePlan } from '../model/RoutePlan';
import { assertPlanId } from '../service/PlanLibraryService';
import { isRecord } from '../util/TypeGuard';
import { validateRoutePlan } from '../validation/InputValidator';
import { isPlanShareToken } from './PlanShareLink';
import { PlanShareRole } from './PlanShareRole';

/** 공유 하나의 편집자 한도 (0005_PlanShares.sql 의 ridgeline_open_shared_plan과 같은 값) */
export const PLAN_SHARE_EDITOR_LIMIT = 20;

/** 내 계획의 공유 상태 (ridgeline_get_plan_share·ridgeline_set_plan_share 결과) */
export interface PlanShareStatus {
  /** 보기 링크 토큰. 꺼져 있으면 null */
  viewToken: string | null;
  /** 수정 링크 토큰. 꺼져 있으면 null */
  editToken: string | null;
  /** 편집자 수 (신원은 받지 않는다) */
  editorCount: number;
}

/** 공유 없음 (서버 빈 결과) */
export const EMPTY_PLAN_SHARE_STATUS: PlanShareStatus = { viewToken: null, editToken: null, editorCount: 0 };

/** 링크로 연 계획 (ridgeline_open_shared_plan 결과 — owner_id·다른 토큰·편집자 정보는 오지 않는다) */
export interface OpenedSharedPlan {
  /** validateRoutePlan으로 검증·정규화한 계획 */
  plan: RoutePlan;
  updatedAt: string;
  role: PlanShareRole;
  /** 수정 링크인데 로그인하지 않아 읽기 전용으로 열었는지 */
  needsLogin: boolean;
  /** 편집자가 가득 차 읽기 전용으로 열었는지 */
  isEditorFull: boolean;
  /** 주인이 자기 링크를 열었는지 */
  isOwner: boolean;
  /** 수정 링크 + 로그인했지만 아직 편집자가 아니어서 읽기 전용으로 열었는지 ("수정 참여"로 등록할 수 있다) */
  canJoin: boolean;
}

/** 공유받은 목록의 이름 최대 길이 (서버가 left(..., 200)으로 자른 값과 같다) */
export const SHARED_PLAN_SUMMARY_MAX_LENGTH = 200;

/** 내가 편집자인 공유 요약 (ridgeline_list_shared_plans 행 — 계획 전체는 열 때 받는다) */
export interface SharedPlanEntry {
  editToken: string;
  /** 계획 이름. 서버 data에 문자열이 없으면 null */
  planName: string | null;
  /** 산 이름. 서버 data에 문자열이 없으면 null */
  mountainName: string | null;
  updatedAt: string;
}

const isPlanShareRole = (value: unknown): value is PlanShareRole =>
  Object.values<unknown>(PlanShareRole).includes(value);

const readTime = (value: unknown): string | null =>
  typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;

/** 요약 문자열 자리: null이거나 문자열(최대 길이로 자른다). 그 밖이면 undefined (응답이 깨졌다) */
const readOptionalSummary = (value: unknown): string | null | undefined => {
  if (value === null) {
    return null;
  }

  return typeof value === 'string' ? value.slice(0, SHARED_PLAN_SUMMARY_MAX_LENGTH) : undefined;
};

/** 토큰 자리: null이거나 형식이 맞는 토큰. 그 밖이면 undefined (응답이 깨졌다) */
const readOptionalToken = (value: unknown): string | null | undefined => {
  if (value === null) {
    return null;
  }

  return isPlanShareToken(value) ? value : undefined;
};

/**
 * 서버에서 받은 계획 data. 신뢰할 수 없는 입력이므로 저장 때와 같은 규칙(validateRoutePlan + id 형식)으로 검증·정규화한다
 * (알려진 필드만 복사). 깨졌으면 null
 */
export const readSharedPlanData = (value: unknown): RoutePlan | null => {
  try {
    const plan = validateRoutePlan(value);

    assertPlanId(plan.id);

    return plan;
  } catch {
    return null;
  }
};

/** set-returning 함수 응답(배열)의 첫 행. 배열이 아니면 undefined, 비었으면 null */
const readFirstRow = (data: unknown): Record<string, unknown> | null | undefined => {
  if (!Array.isArray(data)) {
    return undefined;
  }

  if (data.length === 0) {
    return null;
  }

  const [first] = data as unknown[];

  return isRecord(first) ? first : undefined;
};

/** 공유 상태 응답을 해석한다. 빈 결과면 EMPTY_PLAN_SHARE_STATUS, 형식이 깨졌으면 null */
export const decodePlanShareStatus = (data: unknown): PlanShareStatus | null => {
  const row = readFirstRow(data);

  if (row === null) {
    return EMPTY_PLAN_SHARE_STATUS;
  }

  if (row === undefined) {
    return null;
  }

  const viewToken = readOptionalToken(row.view_token);
  const editToken = readOptionalToken(row.edit_token);
  const editorCount = row.editor_count;

  if (
    viewToken === undefined ||
    editToken === undefined ||
    typeof editorCount !== 'number' ||
    !Number.isInteger(editorCount) ||
    editorCount < 0
  ) {
    return null;
  }

  return { viewToken, editToken, editorCount };
};

/** 링크 열기 응답을 해석한다. 없는 링크(빈 결과)·형식이 깨진 응답·검증을 통과하지 못한 계획은 모두 null */
export const decodeOpenedSharedPlan = (data: unknown): OpenedSharedPlan | null => {
  const row = readFirstRow(data);

  if (!row) {
    return null;
  }

  const plan = readSharedPlanData(row.data);
  const updatedAt = readTime(row.updated_at);
  const { role } = row;

  if (
    plan === null ||
    updatedAt === null ||
    !isPlanShareRole(role) ||
    typeof row.needs_login !== 'boolean' ||
    typeof row.is_editor_full !== 'boolean' ||
    typeof row.is_owner !== 'boolean' ||
    typeof row.can_join !== 'boolean'
  ) {
    return null;
  }

  return {
    plan,
    updatedAt,
    role,
    needsLogin: row.needs_login,
    isEditorFull: row.is_editor_full,
    isOwner: row.is_owner,
    canJoin: row.can_join,
  };
};

/** 공유받은 목록(요약) 응답을 해석한다 (깨진 행은 버리고, 같은 토큰은 처음 것만 남긴다). 배열이 아니면 null */
export const decodeSharedPlanEntries = (data: unknown): SharedPlanEntry[] | null => {
  if (!Array.isArray(data)) {
    return null;
  }

  const entries: SharedPlanEntry[] = [];
  const seen = new Set<string>();

  for (const row of data as unknown[]) {
    if (!isRecord(row)) {
      continue;
    }

    const editToken = row.edit_token;
    const planName = readOptionalSummary(row.plan_name);
    const mountainName = readOptionalSummary(row.mountain_name);
    const updatedAt = readTime(row.updated_at);

    if (
      !isPlanShareToken(editToken) ||
      planName === undefined ||
      mountainName === undefined ||
      updatedAt === null ||
      seen.has(editToken)
    ) {
      continue;
    }

    seen.add(editToken);
    entries.push({ editToken, planName, mountainName, updatedAt });
  }

  return entries;
};

/** 공유 저장 응답(새 updated_at)을 해석한다. 시각이 아니면 null */
export const decodeSharedPlanSavedAt = (data: unknown): string | null => readTime(data);
