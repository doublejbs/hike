import { isRecord } from '../util/TypeGuard';
import { CloudErrorKind } from './CloudErrorKind';

/**
 * 마이그레이션(0001_Init.sql)의 개수 제한 트리거가 내는 오류 메시지.
 * `raise exception using errcode = 'P0001', message = 'RIDGELINE_LIMIT_EXCEEDED', detail = <테이블명>`
 */
export const LIMIT_EXCEEDED_MESSAGE = 'RIDGELINE_LIMIT_EXCEEDED';
/** 0005_PlanShares.sql: Plus가 아닌 계정이 공유 링크를 켤 때 (SQLSTATE P0001) */
export const SUBSCRIPTION_REQUIRED_MESSAGE = 'RIDGELINE_SUBSCRIPTION_REQUIRED';
/** 0005_PlanShares.sql: 공유 계획에 대한 권한 없음 (SQLSTATE P0001) */
export const SHARE_FORBIDDEN_MESSAGE = 'RIDGELINE_SHARE_FORBIDDEN';
export const DEFAULT_CLOUD_ERROR_MESSAGE = '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';

/** Postgres check 제약 위반 */
const CHECK_VIOLATION_CODE = '23514';
/** Postgres 권한 없음 (grant·RLS 설정 문제 — 세션 만료와 구분해 로그아웃하지 않는다) */
const INSUFFICIENT_PRIVILEGE_CODE = '42501';
/** PostgREST JWT 오류 (PGRST301: 만료·검증 실패, PGRST302: 익명 접근 불가, PGRST303: 클레임 검증 실패) */
const AUTH_ERROR_CODES = new Set(['PGRST301', 'PGRST302', 'PGRST303']);
const AUTH_ERROR_STATUS = 401;
const FORBIDDEN_STATUS = 403;
const AUTH_ERROR_NAMES = new Set(['AuthSessionMissingError', 'AuthInvalidTokenResponseError']);
const NETWORK_ERROR_NAMES = new Set(['AuthRetryableFetchError']);
const JWT_PATTERN = /\bjwt\b/i;
const NETWORK_MESSAGE_PATTERN =
  /failed to fetch|fetch failed|networkerror|network request failed|load failed/i;

const MESSAGES: Record<CloudErrorKind, string | null> = {
  [CloudErrorKind.NETWORK]: '서버에 연결할 수 없습니다. 네트워크 연결을 확인해 주세요.',
  [CloudErrorKind.AUTH_EXPIRED]: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
  [CloudErrorKind.LIMIT_EXCEEDED]:
    '저장할 수 있는 개수를 넘었습니다. 기존 항목을 정리한 뒤 다시 시도해 주세요.',
  [CloudErrorKind.TOO_LARGE]: '저장할 데이터가 너무 큽니다.',
  [CloudErrorKind.SUBSCRIPTION_REQUIRED]: 'Trail Studio Plus 구독이 필요한 기능입니다.',
  [CloudErrorKind.SHARE_FORBIDDEN]:
    '이 공유 계획을 바꿀 권한이 없습니다. 링크가 꺼졌거나 새로 만들어졌을 수 있습니다.',
  [CloudErrorKind.FORBIDDEN]:
    '서버 권한 설정을 확인해 주세요. 계정에 이 데이터를 저장·조회할 권한이 없습니다(마이그레이션 적용 여부를 확인해 주세요).',
  [CloudErrorKind.UNKNOWN]: null,
};

const readString = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * supabase-js(PostgREST·Auth)가 준 오류를 분류한다. 원문 메시지는 분류에만 쓰고 화면에 내보내지 않는다.
 * fetch 실패는 TypeError(또는 status 0)와 브라우저별 네트워크 문구로 판별한다.
 * 우선순위: 한도 초과 → 구독 필요·공유 권한 없음(F31) → 크기 초과 → 인증 만료(401·PGRST301~303·JWT·세션 없음) → 권한 없음(403·42501) → 네트워크 → UNKNOWN
 */
export const classifyCloudError = (error: unknown): CloudErrorKind => {
  if (!isRecord(error)) {
    return CloudErrorKind.UNKNOWN;
  }

  const status = typeof error.status === 'number' ? error.status : undefined;
  const code = readString(error.code);
  const message = readString(error.message);
  const name = readString(error.name);

  if (message.startsWith(LIMIT_EXCEEDED_MESSAGE)) {
    return CloudErrorKind.LIMIT_EXCEEDED;
  }

  if (message.startsWith(SUBSCRIPTION_REQUIRED_MESSAGE)) {
    return CloudErrorKind.SUBSCRIPTION_REQUIRED;
  }

  if (message.startsWith(SHARE_FORBIDDEN_MESSAGE)) {
    return CloudErrorKind.SHARE_FORBIDDEN;
  }

  if (code === CHECK_VIOLATION_CODE) {
    return CloudErrorKind.TOO_LARGE;
  }

  if (
    status === AUTH_ERROR_STATUS ||
    AUTH_ERROR_CODES.has(code) ||
    AUTH_ERROR_NAMES.has(name) ||
    JWT_PATTERN.test(message)
  ) {
    return CloudErrorKind.AUTH_EXPIRED;
  }

  if (status === FORBIDDEN_STATUS || code === INSUFFICIENT_PRIVILEGE_CODE) {
    return CloudErrorKind.FORBIDDEN;
  }

  const hasNoResponse = status === undefined || status === 0;

  if (
    status === 0 ||
    NETWORK_ERROR_NAMES.has(name) ||
    (hasNoResponse && NETWORK_MESSAGE_PATTERN.test(message))
  ) {
    return CloudErrorKind.NETWORK;
  }

  return CloudErrorKind.UNKNOWN;
};

/** 분류별 한글 문구. UNKNOWN이면 fallback (호출 맥락에 맞는 문구) */
export const toCloudErrorMessage = (
  kind: CloudErrorKind,
  fallback: string = DEFAULT_CLOUD_ERROR_MESSAGE,
): string => MESSAGES[kind] ?? fallback;
