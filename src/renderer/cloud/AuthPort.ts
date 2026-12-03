import type { AuthProvider } from '@shared/cloud/AuthProvider';
import type { AccountUser } from '@renderer/model/AccountUser';
import type { AuthChangeKind } from '@renderer/model/AuthChangeKind';

/** 로그인 시작 결과 */
export interface OAuthStart {
  /** 시스템 브라우저(데스크탑)·페이지 이동(웹)으로 열 인가 URL */
  url: string;
  /** PKCE 흐름 id (같은 흐름의 verifier로 교환하기 위해). 없으면 null */
  flowId: string | null;
}

/** 인증 상태 알림 (user는 세션이 없으면 null) */
export type AuthChangeListener = (kind: AuthChangeKind, user: AccountUser | null) => void;

/**
 * Supabase Auth 호출 포트. AuthService(로그인 흐름)는 이 인터페이스만 쓰고 테스트는 가짜를 끼운다.
 * 실패하면 분류된 CloudRequestError로 reject 한다. 토큰·code·verifier를 밖으로 내지 않는다.
 */
export interface AuthPort {
  /** 저장된 세션의 사용자 (자동 갱신 포함). 없으면 null */
  getSessionUser: () => Promise<AccountUser | null>;
  /** PKCE 인가 URL을 만든다 (브라우저 이동 없음) */
  startOAuth: (provider: AuthProvider, redirectTo: string) => Promise<OAuthStart>;
  exchangeCode: (code: string, flowId: string | null) => Promise<AccountUser>;
  /**
   * 이 기기의 세션을 지운다 (실패해도 reject 하지 않는다).
   * 인증 클라이언트가 오류 결과를 돌려주거나 throw 하면, 세션 항목이 아직 남아 있을 때만 clearLocalSession으로 직접 지운다
   * (이미 지워졌으면 지우지 않는다 — 그 사이 다시 로그인한 새 세션·진행 중 verifier를 지우지 않게).
   * SIGNED_OUT 알림이 온다고 장담할 수 없으면(직접 지웠거나 throw로 끝났으면) true, 인증 클라이언트가 지우고 알렸으면 false.
   */
  signOut: () => Promise<boolean>;
  /** 인증 클라이언트를 거치지 않고 이 기기의 세션 저장 항목을 직접 지운다 (인증 클라이언트의 로그아웃이 실패했을 때). 던지지 않는다 */
  clearLocalSession: () => void;
  /** 로그인·로그아웃·토큰 갱신·사용자 변경 알림 (다른 탭 포함, 종류와 함께). 해제 함수를 돌려준다 */
  subscribe: (listener: AuthChangeListener) => () => void;
}
