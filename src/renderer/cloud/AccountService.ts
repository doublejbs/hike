import type { AuthProvider } from '@shared/cloud/AuthProvider';
import { useAccountStore } from '@renderer/state/AccountStore';
import type { AccountController } from './AccountController';
import { createAccountController } from './AccountController';
import type { AuthItemStorage, AuthSessionLocation } from './AuthSessionStorage';
import { buildAuthStorageKey } from './AuthSessionStorage';
import type { FlowIdStorage } from './AuthService';
import { createAuthService } from './AuthService';
import type { IntentStorage } from './BillingReturn';
import { captureBillingReturn } from './BillingReturn';
import { getCloudClient } from './CloudClient';
import { CLOUD_CONFIG_RESULT } from './CloudEnv';
import { createSupabaseAuthPort } from './SupabaseAuthPort';
import { createPlatformBillingGateway } from './SupabaseBillingGateway';
import { createSupabaseGateway } from './SupabaseGateway';

const CONNECT_FAILED_MESSAGE =
  '로그인 모듈을 불러오지 못했습니다. 네트워크를 확인한 뒤 앱을 다시 열어 주세요.';
const START_FAILED_MESSAGE = '로그인 상태를 확인하지 못했습니다. 다시 로그인해 주세요.';

let controllerPromise: Promise<AccountController | null> | null = null;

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

/** 로그아웃이 실패했을 때 직접 지울 세션 저장 위치 (CloudClient와 같은 저장 키) */
const readSessionLocation = (): AuthSessionLocation =>
  CLOUD_CONFIG_RESULT.ok
    ? { storage: readLocalStorage(), storageKey: buildAuthStorageKey(CLOUD_CONFIG_RESULT.config.origin) }
    : { storage: null, storageKey: '' };

const createController = async (): Promise<AccountController | null> => {
  try {
    const client = await getCloudClient();
    const authPort = createSupabaseAuthPort(client, readSessionLocation());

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
 * 시작이 실패하면 로그인 화면으로 안내하고 null — 다음 호출(로그인 버튼 등)이 시작을 다시 시도한다.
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

  return controller;
};

/**
 * 앱 시작 시 startAccount보다 먼저: 결제 복귀 쿼리(authKey·토스 오류 code)와 `subscribe=1`을 주소에서 지우고 기억한다.
 * 세션 확인(웹 OAuth 콜백 처리)이 토스 오류 `code`를 OAuth code로 오인하지 않게 한다. 여러 번 불러도 안전하다.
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
  if (!CLOUD_CONFIG_RESULT.ok) {
    useAccountStore.getState().markUnconfigured();

    return;
  }

  await getController();
};

export const signInWithProvider = async (provider: AuthProvider): Promise<void> => {
  await (await getController())?.signIn(provider);
};

export const cancelSignIn = async (): Promise<void> => {
  (await getController())?.cancelSignIn();
};

/** 로그아웃은 시작(start)을 기다리지 않는다 — 시작이 실패한 상태에서도 이 기기의 세션을 지우고 로그인 화면으로 */
export const signOutAccount = async (): Promise<void> => {
  await (await getCreatedController())?.signOut();
};
