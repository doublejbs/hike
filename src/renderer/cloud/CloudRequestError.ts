import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { classifyCloudError, toCloudErrorMessage } from '@shared/cloud/CloudErrorMessage';
import { isRecord } from '@shared/util/TypeGuard';

/** 서버 연동 실패. 분류(kind)와 한글 문구만 담고 Supabase 원문 메시지는 버린다 */
export class CloudRequestError extends Error {
  readonly kind: CloudErrorKind;

  constructor(kind: CloudErrorKind) {
    super(toCloudErrorMessage(kind));
    this.name = 'CloudRequestError';
    this.kind = kind;
  }
}

const readText = (source: Record<string, unknown>, key: string): string | undefined => {
  const value = source[key];

  return typeof value === 'string' ? value : undefined;
};

/**
 * supabase-js가 돌려준 오류(PostgrestError·AuthError·fetch 예외)를 분류한다.
 * PostgREST 오류에는 HTTP 상태가 없어 응답의 status를 함께 넘긴다.
 */
export const toCloudRequestError = (raw: unknown, status?: number): CloudRequestError => {
  if (raw instanceof CloudRequestError) {
    return raw;
  }

  if (!isRecord(raw)) {
    return new CloudRequestError(classifyCloudError({ status }));
  }

  const ownStatus = typeof raw.status === 'number' ? raw.status : undefined;

  return new CloudRequestError(
    classifyCloudError({
      name: readText(raw, 'name'),
      message: readText(raw, 'message'),
      code: readText(raw, 'code'),
      status: ownStatus ?? status,
    }),
  );
};

/** 오류 분류. CloudRequestError가 아니면 원본을 분류한다 */
export const getCloudErrorKind = (error: unknown): CloudErrorKind =>
  error instanceof CloudRequestError ? error.kind : classifyCloudError(error);

/** 화면에 보여 줄 한글 문구 (분류를 알 수 없으면 fallback) */
export const describeCloudFailure = (error: unknown, fallback: string): string =>
  toCloudErrorMessage(getCloudErrorKind(error), fallback);

export const isAuthExpired = (error: unknown): boolean =>
  getCloudErrorKind(error) === CloudErrorKind.AUTH_EXPIRED;
