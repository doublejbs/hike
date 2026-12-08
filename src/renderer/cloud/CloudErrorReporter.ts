import type { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { getCloudErrorKind, isAuthExpired } from './CloudRequestError';

type AuthExpiredHandler = () => void;

let authExpiredHandler: AuthExpiredHandler | null = null;
let hasReportedExpiry = false;

/** 로그인 세션을 열 때 인증 만료 처리(로그아웃 → 안내와 함께 로그인 창)를 등록한다. null이면 해제 */
export const registerAuthExpiredHandler = (handler: AuthExpiredHandler | null): void => {
  authExpiredHandler = handler;
  hasReportedExpiry = false;
};

/**
 * 서버 연동 실패를 보고한다. 인증 만료면 등록된 처리를 세션당 한 번 부른다.
 * 오류 원문·토큰을 로그에 남기지 않는다. 분류를 돌려준다.
 */
export const reportCloudError = (error: unknown): CloudErrorKind => {
  const kind = getCloudErrorKind(error);

  if (isAuthExpired(error) && authExpiredHandler && !hasReportedExpiry) {
    hasReportedExpiry = true;
    authExpiredHandler();
  }

  return kind;
};
