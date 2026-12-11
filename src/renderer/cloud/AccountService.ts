import type { AuthProvider } from '@shared/cloud/AuthProvider';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { trackEvent } from '@renderer/analytics/AnalyticsService';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { useAccountStore } from '@renderer/state/AccountStore';
import type { AccountController } from './AccountController';
import { createAccountController } from './AccountController';
import type { AuthItemStorage, AuthSessionLocation } from './AuthSessionStorage';
import { buildAuthStorageKey } from './AuthSessionStorage';
import type { FlowIdStorage } from './AuthService';
import { createAuthService } from './AuthService';
import type { IntentStorage } from './BillingReturn';
import { captureBillingReturn, discardSubscribeIntent } from './BillingReturn';
import { getCloudClient } from './CloudClient';
import { CLOUD_CONFIG_RESULT } from './CloudEnv';
import { discardPlanSharePending, readPlanSharePendingStorage } from './PlanSharePending';
import { createSupabasePasswordSignIn } from './PasswordSignIn';
import type { RefStorage } from './SignupRef';
import { captureSignupRef, createSupabaseRefAccountPort, recordSignupRef } from './SignupRef';
import { createSupabaseAuthPort } from './SupabaseAuthPort';
import { createPlatformBillingGateway } from './SupabaseBillingGateway';
import { createSupabaseGateway } from './SupabaseGateway';

/** 웹 로그인 콜백 주소의 인가 코드 쿼리 */
const OAUTH_CODE_QUERY_KEY = 'code';

const CONNECT_FAILED_MESSAGE =
  '로그인 모듈을 불러오지 못했습니다. 네트워크를 확인한 뒤 앱을 다시 열어 주세요.';
const START_FAILED_MESSAGE = '로그인 상태를 확인하지 못했습니다. 다시 로그인해 주세요.';

let controllerPromise: Promise<AccountController | null> | null = null;
/** 시작(start)까지 마친 컨트롤러 — 로그인 창 닫기가 기다리지 않고 바로 취소할 수 있게 */
let startedController: AccountController | null = null;
/** 로그인 창을 닫은 횟수 — 컨트롤러 준비(다시 시작)를 기다리는 사이 창을 닫았으면 로그인을 시작하지 않는다 */
let dismissCount = 0;

const readSessionStorage = (): (FlowIdStorage & IntentStorage) | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

const readLocalStorage = (): AuthItemStorage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** 유입 출처(?ref=) 보관 저장소 */
const readRefStorage = (): RefStorage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** 로그아웃이 실패했을 때 직접 지울 세션 저장 위치 (CloudClient와 같은 저장 키) */
const readSessionLocation = (): AuthSessionLocation =>
  CLOUD_CONFIG_RESULT.ok
    ? { storage: readLocalStorage(), storageKey: buildAuthStorageKey(CLOUD_CONFIG_RESULT.config.origin) }
    : { storage: null, storageKey: '' };

const createController = async (): Promise<AccountController | null> => {
  try {
    const client = await getCloudClient();
    const authPort = createSupabaseAuthPort(client, readSessionLocation());
    const refAccount = createSupabaseRefAccountPort(client);

    // 로그인되면(복원·새 로그인 모두) 보관해 둔 유입 출처를 계정에 한 번 남긴다
    useAccountStore.subscribe((state, previous) => {
      if (state.status === AccountStatus.SIGNED_IN && previous.status !== AccountStatus.SIGNED_IN) {
        void recordSignupRef(readRefStorage(), refAccount);
      }

      // 이용 지표 (F34): 로그인 창 열림, 로그인 진행 뒤 로그인됨(세션 복원은 세지 않는다)
      if (state.isLoginDialogOpen && !previous.isLoginDialogOpen) {
        trackEvent(AnalyticsEvent.LOGIN_DIALOG_OPEN);
      }

      if (state.status === AccountStatus.SIGNED_IN && previous.status === AccountStatus.SIGNING_IN) {
        trackEvent(AnalyticsEvent.SIGN_IN);
      }
    });

    return createAccountController({
      authService: createAuthService({
        auth: authPort,
        oauth: {
          getOAuthRedirectUrl: () => window.hike.getOAuthRedirectUrl(),
          beginOAuth: (authorizeUrl) => window.hike.beginOAuth(authorizeUrl),
        },
        getCurrentUrl: () => window.location.href,
        replaceUrl: (url) => window.history.replaceState(window.history.state, '', url),
        flowStorage: readSessionStorage(),
      }),
      subscribeAuth: authPort.subscribe,
      passwordSignIn: createSupabasePasswordSignIn(client),
      gateway: createSupabaseGateway(client),
      // 데스크탑은 null(읽기 전용) — file:// origin은 Edge Function CORS를 통과할 수 없다
      billing: createPlatformBillingGateway(window.hike.getBillingCheckout(), client),
    });
  } catch {
    useAccountStore.getState().setSignedOut(CONNECT_FAILED_MESSAGE);

    return null;
  }
};

/** 만든 컨트롤러 (시작 여부와 무관). 만들기에 실패하면 캐시를 비워 다음 호출에서 다시 만든다 */
const getCreatedController = async (): Promise<AccountController | null> => {
  controllerPromise ??= createController();

  const controller = await controllerPromise;

  if (!controller) {
    controllerPromise = null;
  }

  return controller;
};

/**
 * 시작(세션 확인·인증 구독)까지 마친 컨트롤러. 만들기에 실패하면 다음 호출에서 다시 만든다 —
 * 첫 startAccount가 실패한 뒤 로그인 버튼 등으로 다시 만든 컨트롤러도 start()가 보장된다(start는 성공할 때까지 한 번만 실행된다).
 * 시작이 실패하면 안내와 함께 로그인 창을 열고 null — 다음 호출(로그인 버튼 등)이 시작을 다시 시도한다.
 */
const getController = async (): Promise<AccountController | null> => {
  const controller = await getCreatedController();

  if (!controller) {
    return null;
  }

  try {
    await controller.start();
  } catch {
    useAccountStore.getState().setSignedOut(START_FAILED_MESSAGE);

    return null;
  }

  startedController = controller;

  return controller;
};

/**
 * 앱 시작 시 startAccount보다 먼저: 결제 복귀 쿼리(billingKey·포트원 오류 code)와 `subscribe=1`을 주소에서 지우고 기억한다.
 * 세션 확인(웹 OAuth 콜백 처리)이 포트원 오류 `code`를 OAuth code로 오인하지 않게 한다. 여러 번 불러도 안전하다.
 */
export const captureBillingReturnFromLocation = (): void => {
  captureBillingReturn({
    getCurrentUrl: () => window.location.href,
    replaceUrl: (url) => window.history.replaceState(window.history.state, '', url),
    intentStorage: readSessionStorage(),
  });
};

/** 앱 시작 시 한 번: 설정이 없으면 설정 안내, 있으면 세션 확인 (여러 번 불러도 한 번만 시작한다) */
export const startAccount = async (): Promise<void> => {
  let isOAuthReturn = false;

  try {
    // href 대신 search만 읽는다 (주소 읽기는 로그인 콜백 처리가 맡는다)
    const search = window.location.search ?? '';

    captureSignupRef(search, readRefStorage());
    isOAuthReturn = new URLSearchParams(search).has(OAUTH_CODE_QUERY_KEY);
  } catch {
    // 주소를 읽지 못하면 출처를 남기지 않는다
  }

  if (!CLOUD_CONFIG_RESULT.ok) {
    useAccountStore.getState().markUnconfigured();

    return;
  }

  await getController();

  // 이용 지표 (F34): 웹 로그인은 페이지를 떠났다 돌아오므로, 콜백 주소로 시작해 로그인됐으면 로그인으로 센다
  if (isOAuthReturn && useAccountStore.getState().status === AccountStatus.SIGNED_IN) {
    trackEvent(AnalyticsEvent.SIGN_IN);
  }
};

export const signInWithProvider = async (provider: AuthProvider): Promise<void> => {
  const dismissCountAtStart = dismissCount;
  const controller = await getController();

  // 기다리는 사이(시작 실패 뒤 다시 시작 등) 창을 닫았으면 브라우저를 열지 않는다
  if (!controller || dismissCount !== dismissCountAtStart) {
    return;
  }

  await controller.signIn(provider);
};

/** 이메일·비밀번호 로그인 (운영자가 발급한 계정). 기다리는 사이 창을 닫았으면 시작하지 않는다 */
export const signInWithEmail = async (email: string, password: string): Promise<void> => {
  const dismissCountAtStart = dismissCount;
  const controller = await getController();

  if (!controller || dismissCount !== dismissCountAtStart) {
    return;
  }

  await controller.signInWithPassword(email, password);
};

export const cancelSignIn = async (): Promise<void> => {
  (await getController())?.cancelSignIn();
};

/**
 * 로그인 창 닫기(닫기 버튼·Esc·배경 클릭) — 닫기 처리는 여기 한 곳에서 한다.
 * 창을 닫고, 로그인하지 않고 닫았으므로 구독 표지(`?subscribe=1`)와 공유 수정 링크 표지(F31)를 버린다.
 * 로그인 진행 중이면 그 시도를 곧바로(기다리지 않고) 취소한다 — 그 사이 실패가 창을 다시 열지 않게.
 * 진행 중이 아니면 컨트롤러를 만들거나 시작하지 않는다.
 */
export const dismissLoginDialog = (): void => {
  const store = useAccountStore.getState();
  const isSigningIn = store.status === AccountStatus.SIGNING_IN;

  dismissCount += 1;
  discardSubscribeIntent();
  discardPlanSharePending(readPlanSharePendingStorage());
  store.closeLoginDialog();

  if (!isSigningIn) {
    return;
  }

  if (startedController) {
    startedController.cancelSignIn();

    return;
  }

  // 로그인 중인데 시작된 컨트롤러가 없을 수는 없지만, 있더라도 비로그인 상태로 되돌린다
  useAccountStore.getState().setSignedOut(null);
};

/** 로그아웃은 시작(start)을 기다리지 않는다 — 시작이 실패한 상태에서도 이 기기의 세션을 지우고 비로그인 상태로 */
export const signOutAccount = async (): Promise<void> => {
  await (await getCreatedController())?.signOut();
};
