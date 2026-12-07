import type { AuthProvider } from '@shared/cloud/AuthProvider';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { toCloudErrorMessage } from '@shared/cloud/CloudErrorMessage';
import {
  OAUTH_INVALID_CODE_ERROR,
  OAUTH_MOBILE_REDIRECT_URL,
  isAppReturnRedirectUrl,
  parseOAuthCallback,
  stripOAuthParams,
} from '@shared/cloud/OAuthCallback';
import { OAuthCallbackKind } from '@shared/cloud/OAuthCallbackKind';
import type { HikeApi } from '@shared/ipc/HikeApi';
import type { AccountUser } from '@renderer/model/AccountUser';
import { AuthChangeKind } from '@renderer/model/AuthChangeKind';
import { SignInOutcome } from '@renderer/model/SignInOutcome';
import { toErrorMessage } from '@renderer/util/ErrorMessage';
import type { AuthPort } from './AuthPort';
import { CloudRequestError, getCloudErrorKind } from './CloudRequestError';
import { getActiveCloudSession } from './CloudSession';

const ACCESS_DENIED_ERROR = 'access_denied';
const START_FAILED_MESSAGE = '로그인을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.';
const EXCHANGE_FAILED_MESSAGE = '로그인을 마치지 못했습니다. 다시 시도해 주세요.';
const TIMED_OUT_MESSAGE = '로그인이 제한 시간 안에 끝나지 않았습니다. 다시 시도해 주세요.';
const RESTORE_FAILED_MESSAGE = '로그인 상태를 확인하지 못했습니다. 다시 로그인해 주세요.';
const PREVIOUS_ATTEMPT_PENDING_MESSAGE = '이전 로그인 처리가 끝나지 않았습니다. 잠시 후 다시 시도해 주세요.';

/** 버린 교환이 다른 사용자로 늦게 성공해 세션 저장소가 덮였을 수 있을 때의 안내 */
export const SIGN_IN_CONFLICT_MESSAGE = '다른 로그인 처리와 겹쳐 로그아웃했습니다. 다시 로그인해 주세요.';

/** 공급자·Supabase가 돌려준 오류 코드별 안내. 원문 설명(error_description)은 쓰지 않는다 */
const CALLBACK_ERROR_MESSAGES: Record<string, string> = {
  [ACCESS_DENIED_ERROR]: '로그인을 취소했거나 권한을 허용하지 않았습니다.',
  [OAUTH_INVALID_CODE_ERROR]: '로그인 응답이 올바르지 않습니다. 다시 시도해 주세요.',
};
const DEFAULT_CALLBACK_ERROR_MESSAGE = '로그인하지 못했습니다. 다시 시도해 주세요.';

/**
 * 새 로그인 시도가 앞(취소·대체된) 시도의 교환이 끝나길 기다리는 상한 (ms).
 * 넘기면 새 시도를 시작하지 않고 실패로 돌려준다 — 늦게 끝난 앞 교환이 세션 저장소를 덮어쓸 수 있어
 * 새 시도를 겹쳐 진행하지 않는다. 그 앞 교환은 "버린 교환"이 되어 그다음 시도부터는 기다리지 않는다
 * (영영 끝나지 않아도 다시 로그인할 수 있게). 버린 교환이 늦게 성공하면 settleLateSignIn·finishAttempt 규칙으로 처리한다.
 */
export const SIGN_IN_SETTLE_TIMEOUT_MS = 15_000;

/** 웹: 로그인 페이지로 이동하기 전에 이 탭의 PKCE 흐름 id를 남기는 sessionStorage 키 */
export const OAUTH_FLOW_ID_STORAGE_KEY = 'ridgeline.oauth-flow-id.v1';

export type SignInResult =
  | { outcome: SignInOutcome.SIGNED_IN; user: AccountUser }
  /** message가 null이면 안내 없이 취소 (모바일에서 사용자가 로그인 시트를 닫은 경우 등) */
  | { outcome: SignInOutcome.CANCELLED; message: string | null }
  | { outcome: SignInOutcome.FAILED; message: string }
  | { outcome: SignInOutcome.SUPERSEDED };

export interface RestoreResult {
  user: AccountUser | null;
  /** 로그인 화면에 보여 줄 한글 안내 (웹 콜백 오류·교환 실패) */
  errorMessage: string | null;
}

export interface SignInProgress {
  /** 브라우저(로그인 시트)에서 로그인을 마치길 기다리는지 (앱으로 돌아오는 redirect — 데스크탑 루프백·모바일 딥링크) */
  isAwaitingBrowser: boolean;
}

/** 탭별 저장소 (sessionStorage의 필요한 부분) */
export interface FlowIdStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface AuthServiceDependencies {
  auth: AuthPort;
  oauth: Pick<HikeApi, 'getOAuthRedirectUrl' | 'beginOAuth'>;
  /** 현재 페이지 주소 (웹 로그인 콜백 확인) */
  getCurrentUrl: () => string;
  /** 주소 표시줄을 바꾼다 (history.replaceState — 새로 고침해도 code를 다시 쓰지 않게) */
  replaceUrl: (url: string) => void;
  /** 웹 흐름 id 보관 (sessionStorage). 쓸 수 없거나 데스크탑이면 null */
  flowStorage?: FlowIdStorage | null;
  /** 지금 로그인된(계정 데이터 세션이 열린) 사용자 id. 없으면 null — 기본은 활성 계정 세션 */
  getSignedInUserId?: () => string | null;
}

export interface AuthService {
  signIn: (provider: AuthProvider, onProgress?: (progress: SignInProgress) => void) => Promise<SignInResult>;
  /** 진행 중인 로그인 시도의 결과를 버린다 (데스크탑 대기 취소) */
  cancelSignIn: () => void;
  /** 웹 콜백(code·error)을 처리하고, 없으면 저장된 세션을 확인한다 */
  restoreSession: () => Promise<RestoreResult>;
  signOut: () => Promise<void>;
  /**
   * 인증 알림을 무시해야 하는지 (AccountController가 알림마다 먼저 묻는다).
   * - 명시적 로그아웃 뒤 SIGNED_OUT이 오기 전까지의 세션 알림(늦게 온 토큰 갱신·로그인)
   * - 취소·대체된 시도의 교환(버린 교환은 진행 중인 시도가 있을 때만)이 진행 중일 때의 SIGNED_IN
   * - 늦게 성공해 되돌린 계정·진행 중인 시도가 끝나길 기다리는 버린 교환 사용자의 SIGNED_IN
   */
  shouldIgnoreAuthChange: (kind: AuthChangeKind, user: AccountUser | null) => boolean;
  /**
   * 버린 교환이 다른 사용자로 늦게 성공해 로그인된 계정의 세션 저장소가 덮였을 수 있을 때 부를 처리를 등록한다
   * (AccountController가 안내와 함께 로그아웃시킨다). 등록하지 않았으면 이 기기의 세션만 지운다.
   */
  setSignInConflictHandler: (handler: ((message: string) => void) | null) => void;
}

/** 진행 중인 앞 시도의 교환 */
interface PendingExchange {
  /** 교환(과 되돌리기)이 성공·실패 어느 쪽으로든 끝나면 resolve (reject 하지 않는다) */
  settled: Promise<void>;
  /** 새 시도가 상한까지 기다렸는데 끝나지 않아 더는 기다리지 않기로 했는지 */
  isAbandoned: boolean;
}

const toCallbackErrorMessage = (errorCode: string): string =>
  CALLBACK_ERROR_MESSAGES[errorCode] ?? DEFAULT_CALLBACK_ERROR_MESSAGE;

/** 교환 실패 안내: 네트워크만 구분하고 나머지(만료된 code·verifier 없음 등)는 일반 안내. 원문은 쓰지 않는다 */
const toExchangeErrorMessage = (error: unknown): string =>
  getCloudErrorKind(error) === CloudErrorKind.NETWORK
    ? toCloudErrorMessage(CloudErrorKind.NETWORK)
    : EXCHANGE_FAILED_MESSAGE;

/**
 * 로그인 흐름 (PKCE). 데스크탑·웹 모두 같은 순서다:
 * redirect URL → 인가 URL(브라우저 이동 없이) → window.hike.beginOAuth → 콜백 URL 해석 → code 교환.
 * 웹은 beginOAuth가 페이지를 이동시키므로 돌아온 페이지의 restoreSession에서 교환한다.
 */
export const createAuthService = ({
  auth,
  oauth,
  getCurrentUrl,
  replaceUrl,
  flowStorage = null,
  getSignedInUserId = () => getActiveCloudSession()?.userId ?? null,
}: AuthServiceDependencies): AuthService => {
  let attempt = 0;
  /** 교환 요청이 진행 중인 시도 번호와 그 교환 (버린 교환은 새 시도의 교환과 겹쳐 진행될 수 있다) */
  const exchangingAttempts = new Map<number, PendingExchange>();
  /** 늦게 성공한 교환을 되돌린 계정 (그 SIGNED_IN 알림을 무시한다 — SIGNED_OUT이 오면 지운다) */
  let discardedUserId: string | null = null;
  /** 명시적으로 로그아웃했고 아직 SIGNED_OUT 알림을 받지 못했는지 */
  let isSigningOut = false;
  /** 진행 중인 마지막 교환 — 새 시도는 이것이 끝난 뒤(버린 교환이면 기다리지 않고) 시작한다 */
  let pendingExchange: PendingExchange | null = null;
  let handleSignInConflict: ((message: string) => void) | null = null;
  /** signIn이 진행 중인 마지막 시도 번호 (끝나면 null) */
  let signingInToken: number | null = null;
  /**
   * 진행 중인 시도가 있을 때 늦게 성공한 버린 교환의 사용자. 바로 로그아웃하면 진행 중인 시도의 PKCE verifier·세션까지 지워지므로
   * 기록만 해 두고 그 시도가 끝날 때(finishAttempt) 또는 취소할 때 정리한다
   */
  let deferredLateUserId: string | null = null;
  /** 취소하며 시작한 되돌리기 (다음 시도는 이것이 끝난 뒤 시작한다 — 되돌리기가 새 시도의 verifier를 지우지 않게) */
  let revertingLateSignIn: Promise<void> | null = null;
  /** 직접 지운 로그아웃의 정리가 더 새 로그아웃에 덮이지 않게 세는 번호 */
  let signOutGeneration = 0;

  const isCurrentAttempt = (token: number): boolean => token === attempt;

  /** signIn이 진행 중이고 취소·대체되지 않았는지 (브라우저 대기 중이거나, 교환은 끝났지만 결과를 돌려주기 전) */
  const isAttemptInProgress = (): boolean => signingInToken !== null && isCurrentAttempt(signingInToken);

  /** SIGNED_OUT 알림을 받았을 때의 정리 */
  const resetSignOutState = (): void => {
    isSigningOut = false;
    discardedUserId = null;
  };

  /**
   * 앞 시도의 교환이 상한 안에 끝나면(또는 기다릴 교환이 없거나 이미 버린 교환이면) true, 넘기면 false.
   * 넘긴 교환은 버린 교환으로 표시해 다음 시도가 다시 기다리지 않게 한다. 타이머는 항상 정리한다.
   */
  const waitForSettling = async (): Promise<boolean> => {
    const pending = pendingExchange;

    if (pending === null || pending.isAbandoned) {
      return true;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), SIGN_IN_SETTLE_TIMEOUT_MS);
    });

    try {
      const isSettled = await Promise.race([pending.settled.then(() => true), timeout]);

      if (!isSettled) {
        pending.isAbandoned = true;
      }

      return isSettled;
    } finally {
      clearTimeout(timer);
    }
  };

  /**
   * 이 기기의 세션을 지운다. 인증 클라이언트가 실패(throw)해도 세션 저장 항목을 직접 지우고 reject 하지 않는다.
   * 직접 지웠으면 SIGNED_OUT 알림이 오지 않으므로 그 정리를 직접 한다 — 이미 대기 중인 알림(포트가 다음 틱으로 미룬 것)이
   * 먼저 처리되도록 알림과 같은 다음 틱에 한다. 그 사이 새 로그아웃이 시작됐으면 그쪽에 맡긴다.
   */
  const signOutLocally = async (): Promise<void> => {
    signOutGeneration += 1;

    const generation = signOutGeneration;
    let isClearedDirectly: boolean;

    try {
      isClearedDirectly = await auth.signOut();
    } catch {
      auth.clearLocalSession();
      isClearedDirectly = true;
    }

    if (isClearedDirectly) {
      setTimeout(() => {
        if (generation === signOutGeneration) {
          resetSignOutState();
        }
      }, 0);
    }
  };

  /** 세션 저장소가 겹친 로그인으로 덮였을 수 있을 때: 등록된 처리(안내와 함께 로그아웃)를 부르고, 없으면 이 기기의 세션만 지운다 */
  const resolveSignInConflict = async (): Promise<void> => {
    if (handleSignInConflict !== null) {
      handleSignInConflict(SIGN_IN_CONFLICT_MESSAGE);

      return;
    }

    isSigningOut = true;
    await signOutLocally();
  };

  /**
   * 취소·대체된 시도의 교환이 늦게 성공했을 때(supabase-js가 세션을 이미 저장).
   * - 기다리던 교환이면: 이 기기의 세션을 지워 되돌린다 (새 시도는 이 처리가 끝난 뒤 시작한다).
   * - 버린 교환인데 새 시도가 진행 중이면: 로그아웃이 그 시도의 verifier·세션을 지우므로 사용자 id만 기록하고
   *   그 시도가 끝날 때(finishAttempt)·취소할 때(cancelSignIn) 정리한다.
   * - 버린 교환인데 진행 중인 시도가 없으면 새 시도가 겹쳐 진행됐을 수 있다:
   *   같은 사용자로 로그인돼 있으면 그대로 두고, 로그인된 세션이 없으면 되돌리고,
   *   다른 사용자로 로그인돼 있으면 세션 저장소가 덮였을 수 있으므로 안내와 함께 로그아웃시킨다.
   */
  const settleLateSignIn = async (user: AccountUser, isAbandoned: boolean): Promise<void> => {
    if (isAbandoned && isAttemptInProgress()) {
      deferredLateUserId = user.id;

      return;
    }

    const signedInUserId = isAbandoned ? getSignedInUserId() : null;

    if (signedInUserId === user.id) {
      return;
    }

    discardedUserId = user.id;

    if (signedInUserId !== null) {
      await resolveSignInConflict();

      return;
    }

    await signOutLocally();
  };

  /**
   * 시도 token의 signIn이 끝날 때, 그 사이 늦게 성공한 버린 교환(deferredLateUserId)을 정리한다.
   * 이 시도가 같은 사용자로 성공했으면 그대로, 다른 사용자로 성공했으면 세션 저장소가 덮였을 수 있으므로 충돌 처리,
   * 실패·취소·시간 초과로 끝났으면 이제 진행 중인 흐름이 없으므로 이 기기의 세션을 지워 되돌린다.
   */
  const finishAttempt = async (token: number, result: SignInResult): Promise<SignInResult> => {
    if (signingInToken !== token) {
      return result;
    }

    signingInToken = null;

    const lateUserId = deferredLateUserId;

    deferredLateUserId = null;

    if (lateUserId === null) {
      return result;
    }

    discardedUserId = lateUserId;

    if (result.outcome !== SignInOutcome.SIGNED_IN) {
      await signOutLocally();

      return result;
    }

    if (result.user.id === lateUserId) {
      discardedUserId = null;

      return result;
    }

    // 등록된 처리(AccountController)는 계정 화면을 안내와 함께 로그아웃시키고 시도를 대체한다
    await resolveSignInConflict();

    return isCurrentAttempt(token)
      ? { outcome: SignInOutcome.FAILED, message: SIGN_IN_CONFLICT_MESSAGE }
      : { outcome: SignInOutcome.SUPERSEDED };
  };

  /** 취소로 진행 중인 시도가 없어졌을 때, 기록해 둔 버린 교환의 늦은 성공을 되돌린다 */
  const revertDeferredLateSignIn = (): void => {
    const lateUserId = deferredLateUserId;

    if (lateUserId === null) {
      return;
    }

    deferredLateUserId = null;
    discardedUserId = lateUserId;

    const reverting = signOutLocally().finally(() => {
      if (revertingLateSignIn === reverting) {
        revertingLateSignIn = null;
      }
    });

    revertingLateSignIn = reverting;
  };

  const exchange = async (code: string, flowId: string | null): Promise<SignInResult> => {
    try {
      return { outcome: SignInOutcome.SIGNED_IN, user: await auth.exchangeCode(code, flowId) };
    } catch (error) {
      return { outcome: SignInOutcome.FAILED, message: toExchangeErrorMessage(error) };
    }
  };

  /**
   * 시도 token의 code를 교환한다. 그 사이 취소·새 시도로 대체됐는데 교환이 성공했으면(supabase-js가 세션을 이미 저장)
   * 이 기기의 세션을 지워(signOut local) 되돌린다 — 취소한 로그인이 뒤늦게 계정을 바꾸지 않게.
   */
  const exchangeForAttempt = async (
    token: number,
    code: string,
    flowId: string | null,
  ): Promise<SignInResult> => {
    const pending: PendingExchange = { settled: Promise.resolve(), isAbandoned: false };

    exchangingAttempts.set(token, pending);

    const run = async (): Promise<SignInResult> => {
      try {
        const result = await exchange(code, flowId);

        if (!isCurrentAttempt(token) && result.outcome === SignInOutcome.SIGNED_IN) {
          await settleLateSignIn(result.user, pending.isAbandoned);
        } else if (result.outcome === SignInOutcome.SIGNED_IN) {
          discardedUserId = null;
        }

        return result;
      } finally {
        exchangingAttempts.delete(token);

        if (pendingExchange === pending) {
          pendingExchange = null;
        }
      }
    };
    const running = run();

    // 교환(과 되돌리기)이 실패로 끝나도 기다리는 쪽에는 "끝남"으로만 알린다 — 기다리는 시도가 없을 때 처리되지 않은 reject를 남기지 않게
    pending.settled = running.then(
      () => undefined,
      () => undefined,
    );
    pendingExchange = pending;

    const result = await running;

    return isCurrentAttempt(token) ? result : { outcome: SignInOutcome.SUPERSEDED };
  };

  /** 웹: 이 탭의 흐름 id를 남긴다 (실패는 무시 — 없으면 supabase-js가 가장 최근 흐름의 verifier를 쓴다) */
  const saveFlowId = (flowId: string | null): void => {
    try {
      if (flowId) {
        flowStorage?.setItem(OAUTH_FLOW_ID_STORAGE_KEY, flowId);
      } else {
        flowStorage?.removeItem(OAUTH_FLOW_ID_STORAGE_KEY);
      }
    } catch {
      // 저장소를 쓸 수 없으면 흐름 id 없이 교환한다
    }
  };

  /** 웹 콜백으로 돌아왔을 때 남겨 둔 흐름 id를 꺼내고 지운다 */
  const takeFlowId = (): string | null => {
    try {
      const flowId = flowStorage?.getItem(OAUTH_FLOW_ID_STORAGE_KEY) ?? null;

      flowStorage?.removeItem(OAUTH_FLOW_ID_STORAGE_KEY);

      return flowId;
    } catch {
      return null;
    }
  };

  /** 시도 token의 로그인 흐름 (끝난 뒤의 정리는 signIn이 finishAttempt로 한다) */
  const runSignIn = async (
    token: number,
    provider: AuthProvider,
    onProgress?: (progress: SignInProgress) => void,
  ): Promise<SignInResult> => {
    let callbackUrl: string | null;
    let flowId: string | null;
    let isMobileDeepLink: boolean;

    // 취소한 앞 시도의 교환이 아직 진행 중이면 끝(과 되돌리기)을 기다린다 — 그 결과가 이 시도의 세션을 덮지 않게
    const isSettled = await waitForSettling();

    // 취소하며 시작한 되돌리기(로그아웃)가 이 시도의 verifier를 지우지 않도록 끝난 뒤 시작한다
    if (revertingLateSignIn !== null) {
      await revertingLateSignIn;
    }

    if (!isCurrentAttempt(token)) {
      return { outcome: SignInOutcome.SUPERSEDED };
    }

    // 상한을 넘기면 겹쳐 진행하지 않고 실패시킨다 (앞 교환은 끝나면 새 시도가 없으므로 되돌려진다)
    if (!isSettled) {
      return { outcome: SignInOutcome.FAILED, message: PREVIOUS_ATTEMPT_PENDING_MESSAGE };
    }

    try {
      const redirectUrl = await oauth.getOAuthRedirectUrl();
      const start = await auth.startOAuth(provider, redirectUrl);
      const isAppReturn = isAppReturnRedirectUrl(redirectUrl);

      isMobileDeepLink = redirectUrl === OAUTH_MOBILE_REDIRECT_URL;

      if (!isCurrentAttempt(token)) {
        return { outcome: SignInOutcome.SUPERSEDED };
      }

      flowId = start.flowId;

      // 웹은 페이지를 떠나므로 흐름 id를 탭 저장소에 남긴다(두 탭이 동시에 로그인해도 각자의 verifier로 교환)
      if (!isAppReturn) {
        saveFlowId(flowId);
      }

      onProgress?.({ isAwaitingBrowser: isAppReturn });
      callbackUrl = await oauth.beginOAuth(start.url);
    } catch (error) {
      if (!isCurrentAttempt(token)) {
        return { outcome: SignInOutcome.SUPERSEDED };
      }

      // beginOAuth의 reject는 한글 문구(포트 사용 불가 등), 인가 URL 생성 실패는 분류 문구
      const message =
        error instanceof CloudRequestError
          ? toCloudErrorMessage(error.kind, START_FAILED_MESSAGE)
          : toErrorMessage(error, START_FAILED_MESSAGE);

      return { outcome: SignInOutcome.FAILED, message };
    }

    if (!isCurrentAttempt(token)) {
      return { outcome: SignInOutcome.SUPERSEDED };
    }

    // 모바일 딥링크의 null은 사용자가 시트를 닫았거나(대부분) 시간 초과 — 구분할 수 없으므로 안내 없이 취소한다
    if (callbackUrl === null) {
      return { outcome: SignInOutcome.CANCELLED, message: isMobileDeepLink ? null : TIMED_OUT_MESSAGE };
    }

    const callback = parseOAuthCallback(callbackUrl);

    if (callback.kind === OAuthCallbackKind.ERROR) {
      return { outcome: SignInOutcome.FAILED, message: toCallbackErrorMessage(callback.errorCode) };
    }

    if (callback.kind === OAuthCallbackKind.NONE) {
      return { outcome: SignInOutcome.FAILED, message: DEFAULT_CALLBACK_ERROR_MESSAGE };
    }

    return exchangeForAttempt(token, callback.code, flowId);
  };

  const signIn: AuthService['signIn'] = async (provider, onProgress) => {
    attempt += 1;
    isSigningOut = false;

    const token = attempt;

    signingInToken = token;

    let result: SignInResult;

    try {
      result = await runSignIn(token, provider, onProgress);
    } catch {
      // 예상치 못한 예외도 finishAttempt를 거쳐 진행 중 표시·기록해 둔 늦은 성공을 정리한다 (reject 하지 않는다)
      result = isCurrentAttempt(token)
        ? { outcome: SignInOutcome.FAILED, message: EXCHANGE_FAILED_MESSAGE }
        : { outcome: SignInOutcome.SUPERSEDED };
    }

    return finishAttempt(token, result);
  };

  const cancelSignIn = (): void => {
    attempt += 1;
    revertDeferredLateSignIn();
  };

  const readSessionUser = async (): Promise<RestoreResult> => {
    try {
      return { user: await auth.getSessionUser(), errorMessage: null };
    } catch (error) {
      return {
        user: null,
        errorMessage: toCloudErrorMessage(getCloudErrorKind(error), RESTORE_FAILED_MESSAGE),
      };
    }
  };

  const restoreSession = async (): Promise<RestoreResult> => {
    const currentUrl = getCurrentUrl();
    const callback = parseOAuthCallback(currentUrl);

    if (callback.kind === OAuthCallbackKind.NONE) {
      return readSessionUser();
    }

    // 새로 고침·뒤로 가기로 같은 code를 다시 쓰지 않도록 먼저 주소에서 지운다
    replaceUrl(stripOAuthParams(currentUrl));

    /*
     * 흐름 id: supabase-js 2.120(auth-js)은 PKCE 흐름마다 flowId를 만들어 signInWithOAuth 결과로 돌려주고
     * verifier를 흐름별 슬롯에 저장한다. redirect URL에 sb_flow_id를 붙이는 옵션(experimental.appendPkceFlowIdToRedirects)은
     * 켜지 않았으므로(Redirect URLs 정확 일치 등록이 깨질 수 있음), flowId 없이 교환하면 localStorage의 "가장 최근 흐름" verifier를 쓴다 —
     * 두 탭이 동시에 로그인하면 먼저 시작한 탭의 교환이 실패한다. 그래서 이동 전에 sessionStorage(탭별)에 남긴 flowId를 넘긴다.
     */
    const flowId = takeFlowId();

    if (callback.kind === OAuthCallbackKind.ERROR) {
      const session = await readSessionUser();

      return session.user
        ? session
        : { user: null, errorMessage: toCallbackErrorMessage(callback.errorCode) };
    }

    const result = await exchange(callback.code, flowId);

    if (result.outcome === SignInOutcome.SIGNED_IN) {
      return { user: result.user, errorMessage: null };
    }

    const session = await readSessionUser();

    return session.user
      ? session
      : { user: null, errorMessage: result.outcome === SignInOutcome.FAILED ? result.message : null };
  };

  const signOut = async (): Promise<void> => {
    attempt += 1;
    isSigningOut = true;
    // 로그아웃이 세션을 지우므로 기록해 둔 버린 교환의 되돌리기는 따로 하지 않는다
    deferredLateUserId = null;
    await signOutLocally();
  };

  const shouldIgnoreAuthChange: AuthService['shouldIgnoreAuthChange'] = (kind, user) => {
    if (kind === AuthChangeKind.SIGNED_OUT) {
      resetSignOutState();

      return false;
    }

    if (isSigningOut) {
      return true;
    }

    if (kind !== AuthChangeKind.SIGNED_IN) {
      return false;
    }

    if (user !== null && (user.id === discardedUserId || user.id === deferredLateUserId)) {
      return true;
    }

    /*
     * 취소·대체된 시도의 교환이 진행 중이면 그 SIGNED_IN(교환이 끝나기 전에 온다)일 수 있어 무시한다.
     * 버린 교환은 영영 끝나지 않을 수 있으므로, 진행 중인 시도가 있을 때만(그 시도의 결과가 계정을 정한다) 무시한다 —
     * 그 밖에는 다른 탭의 정상 로그인을 받고, 버린 교환의 늦은 성공 알림은 discardedUserId·deferredLateUserId로 거른다.
     */
    const isAttempting = isAttemptInProgress();

    return [...exchangingAttempts].some(
      ([token, pending]) => !isCurrentAttempt(token) && (!pending.isAbandoned || isAttempting),
    );
  };

  const setSignInConflictHandler: AuthService['setSignInConflictHandler'] = (handler) => {
    handleSignInConflict = handler;
  };

  return { signIn, cancelSignIn, restoreSession, signOut, shouldIgnoreAuthChange, setSignInConflictHandler };
};
