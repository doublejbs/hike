import { BillingCallbackKind } from '@shared/billing/BillingCallbackKind';
import type { BillingCallbackResult } from '@shared/billing/BillingCallback';
import { parseBillingCallback, stripBillingParams } from '@shared/billing/BillingCallback';
import { hasSubscribeParam, stripSubscribeParam } from '@shared/billing/SubscribeIntent';

/** `?subscribe=1`로 들어온 뒤 로그인(페이지 이동)을 거쳐도 구독 화면을 열도록 탭별로 남기는 표지 */
export const SUBSCRIBE_INTENT_STORAGE_KEY = 'ridgeline.subscribe-intent.v1';
const SUBSCRIBE_INTENT_VALUE = '1';

/** 결제·구독 표지를 남기는 저장소 (브라우저: sessionStorage) */
export interface IntentStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface BillingReturnDependencies {
  getCurrentUrl: () => string;
  /** 기록을 새로 쌓지 않고 주소만 바꾼다 (history.replaceState) */
  replaceUrl: (url: string) => void;
  intentStorage: IntentStorage | null;
}

/** 결제창에서 돌아온 결과 (주소에서 지운 뒤 메모리에만 둔다 — 스토어·로그에 넣지 않는다) */
export type PendingBillingCallback = Exclude<BillingCallbackResult, { kind: BillingCallbackKind.NONE }>;

let pendingCallback: PendingBillingCallback | null = null;
/** 시작 시 받은 표지 저장소 (꺼낼 때 다시 쓴다) */
let intentStorageRef: IntentStorage | null = null;
/** sessionStorage를 쓸 수 없을 때의 대체 */
let hasMemoryIntent = false;

const writeIntent = (storage: IntentStorage | null): void => {
  hasMemoryIntent = true;

  try {
    storage?.setItem(SUBSCRIBE_INTENT_STORAGE_KEY, SUBSCRIBE_INTENT_VALUE);
  } catch {
    // 저장소를 쓸 수 없으면 이 페이지 동안만 기억한다
  }
};

/**
 * 앱 시작 시(로그인 세션 확인 전) 한 번: 주소의 결제 결과(`billing=…`, authKey 등)와 `subscribe=1`을 읽고 곧바로 주소에서 지운다.
 * - authKey가 주소·기록·리퍼러에 남지 않게 한다.
 * - 결제 실패 주소의 `code`(토스 오류 코드)를 OAuth `code`로 오인해 교환하지 않도록 AuthService보다 먼저 지운다.
 * 여러 번 불러도 안전하다 — 이미 지운 주소에서는 아무것도 바꾸지 않고, 앞서 읽은 결과를 덮지 않는다(StrictMode 이중 실행).
 */
export const captureBillingReturn = ({ getCurrentUrl, replaceUrl, intentStorage }: BillingReturnDependencies): void => {
  let currentUrl: string;

  // 주소를 읽지 못해도 로그인 흐름은 막지 않는다
  try {
    currentUrl = getCurrentUrl();
  } catch {
    return;
  }

  const callback = parseBillingCallback(currentUrl);
  const hasIntent = hasSubscribeParam(currentUrl);
  // stripBillingParams는 code·message도 지우므로 결제 표지(billing=success|fail)가 있을 때만 쓴다 — OAuth code를 남긴다
  const withoutBilling = callback.kind === BillingCallbackKind.NONE ? currentUrl : stripBillingParams(currentUrl);
  const strippedUrl = stripSubscribeParam(withoutBilling);

  intentStorageRef = intentStorage;

  if (strippedUrl !== currentUrl) {
    replaceUrl(strippedUrl);
  }

  if (callback.kind !== BillingCallbackKind.NONE) {
    pendingCallback = callback;
  }

  if (hasIntent) {
    writeIntent(intentStorage);
  }
};

/** 처리할 결제 결과를 한 번만 꺼낸다 (같은 authKey로 billing-confirm을 두 번 보내지 않게) */
export const takePendingBillingCallback = (): PendingBillingCallback | null => {
  const callback = pendingCallback;

  pendingCallback = null;

  return callback;
};

/** `?subscribe=1`로 들어왔는지 보기만 한다 (지우지 않는다 — 비로그인 시작 때 로그인 창을 Plus 안내로 열지 정할 때) */
export const hasSubscribeIntent = (): boolean => {
  if (hasMemoryIntent) {
    return true;
  }

  try {
    return intentStorageRef?.getItem(SUBSCRIBE_INTENT_STORAGE_KEY) === SUBSCRIBE_INTENT_VALUE;
  } catch {
    return false;
  }
};

/** `?subscribe=1`로 들어왔는지 한 번만 꺼낸다 (꺼내면 지운다) */
export const takeSubscribeIntent = (): boolean => {
  const storage = intentStorageRef;
  let hasStoredIntent = false;

  try {
    hasStoredIntent = storage?.getItem(SUBSCRIBE_INTENT_STORAGE_KEY) === SUBSCRIBE_INTENT_VALUE;
    storage?.removeItem(SUBSCRIBE_INTENT_STORAGE_KEY);
  } catch {
    // 읽지 못하면 메모리 표지만 본다
  }

  const hasIntent = hasStoredIntent || hasMemoryIntent;

  hasMemoryIntent = false;

  return hasIntent;
};

/** 구독 표지를 버린다 (로그인하지 않고 로그인 창을 닫았을 때 — 나중의 로그인이 뜻밖에 구독 화면을 열지 않게) */
export const discardSubscribeIntent = (): void => {
  takeSubscribeIntent();
};

/**
 * 로그인하지 않은 채 결제창에서 돌아왔을 때: 받은 결과(authKey 포함)를 메모리에서 바로 버린다.
 * 같은 페이지 수명에서 나중에(다른 계정으로) 로그인해 확정이 나가지 않게 — 확정은 복귀 시점의 로그인 사용자에게만 한다.
 * 버린 결과가 결제 성공이면 true (로그인 창에서 "로그인 후 다시 구독" 안내).
 */
export const discardPendingBillingCallback = (): boolean => {
  const callback = takePendingBillingCallback();

  return callback?.kind === BillingCallbackKind.SUCCESS;
};
