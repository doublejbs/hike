import { appendBillingKey, buildBillingReturnUrl, resolveCallbackErrorCode } from '@shared/billing/BillingCallback';
import type { BillingAuthRequest, BillingCheckout } from '@shared/billing/BillingCheckout';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { resolveOrderName, resolvePrice } from '@shared/billing/BillingPricing';
import { BillingRequestError } from '@shared/billing/BillingRequestError';
import { isValidCustomerKey } from '@shared/billing/CustomerKeyRule';
import { resolvePortOneClientConfig } from '@shared/billing/PortOneClientConfig';
import type { HikeApi } from '@shared/ipc/HikeApi';
import { isRecord } from '@shared/util/TypeGuard';

/** 포트원 V2 브라우저 SDK (공식 문서의 스크립트 주소 — 전역 window.PortOne). 버전 고정·SRI 해시는 제공되지 않는다 */
export const PORTONE_SDK_URL = 'https://cdn.portone.io/v2/browser-sdk.js';
/** 자동결제(빌링키)에 등록할 결제수단 — 카드 */
export const PORTONE_BILLING_KEY_METHOD = 'CARD';
/** 결제창에 표시할 금액의 통화. KG이니시스는 displayAmount·currency가 있어야 PC에서 공동인증서 없는 신규 결제창을 연다 */
export const PORTONE_DISPLAY_CURRENCY = 'KRW';
/** fullName 최대 길이 */
const MAX_CUSTOMER_NAME_LENGTH = 100;
const MAX_BILLING_KEY_LENGTH = 200;
const HYPHEN_PATTERN = /-/g;

/** requestIssueBillingKey 인자 (SDK V2 중 쓰는 것만) */
export interface PortOneIssueBillingKeyRequest {
  storeId: string;
  channelKey: string;
  billingKeyMethod: string;
  issueId: string;
  issueName: string;
  /** 결제창에 표시만 하는 금액 (청구는 서버가 한다) */
  displayAmount: number;
  currency: string;
  customer: {
    customerId: string;
    email?: string;
    fullName?: string;
    phoneNumber?: string;
  };
  redirectUrl: string;
  forceRedirect: boolean;
}

/** SDK가 window.PortOne으로 노출하는 객체 중 쓰는 부분. 이동 없이 끝나면 결과(billingKey 또는 code·message)를 돌려준다 */
export interface PortOneSdk {
  requestIssueBillingKey: (request: PortOneIssueBillingKeyRequest) => Promise<unknown>;
}

/** SDK를 불러와 PortOne 객체를 돌려준다. 실패하면 reject */
export type PortOneSdkLoader = () => Promise<PortOneSdk>;

/** 어댑터가 쓰는 window.location 부분 */
interface PortOneBillingLocation {
  readonly origin: string;
  readonly pathname: string;
  assign: (url: string) => void;
}

interface PortOneBillingDependencies {
  /** VITE_PORTONE_STORE_ID (빌드 시 치환된 값) */
  storeId: string | undefined;
  /** VITE_PORTONE_CHANNEL_KEY (빌드 시 치환된 값) */
  channelKey: string | undefined;
  getLocation: () => PortOneBillingLocation;
  loadSdk: PortOneSdkLoader;
  /** 발급 요청마다 새 UUID (브라우저: crypto.randomUUID) */
  createUuid: () => string;
}

type PortOneBillingApi = Pick<HikeApi, 'getBillingCheckout' | 'requestBillingAuth'>;

/** 스크립트가 남긴 전역에서 PortOne 객체를 꺼낸다 */
const readSdk = (scope: object): PortOneSdk | null => {
  const sdk: unknown = Reflect.get(scope, 'PortOne');

  return isRecord(sdk) && typeof sdk.requestIssueBillingKey === 'function' ? (sdk as unknown as PortOneSdk) : null;
};

interface ScriptHost {
  document: Pick<Document, 'createElement' | 'head'>;
  /** 스크립트가 PortOne을 붙이는 전역 (브라우저: window) */
  scope: object;
}

/**
 * 결제를 시작할 때 처음 한 번 SDK 스크립트를 붙인다(앱 시작 시에는 불러오지 않는다).
 * 이미 불러왔으면 그대로 쓰고, 불러오기에 실패하면 다음 시도에서 다시 붙인다.
 */
export const createScriptPortOneSdkLoader = ({ document, scope }: ScriptHost): PortOneSdkLoader => {
  let loading: Promise<PortOneSdk> | null = null;

  const appendScript = async (): Promise<PortOneSdk> => {
    const existing = readSdk(scope);

    if (existing) {
      return existing;
    }

    const script = document.createElement('script');

    script.src = PORTONE_SDK_URL;
    script.async = true;

    await new Promise<void>((resolve, reject) => {
      script.addEventListener('load', () => resolve(), { once: true });
      script.addEventListener('error', () => reject(new Error('결제 모듈을 불러오지 못했습니다.')), { once: true });
      document.head.append(script);
    });

    const sdk = readSdk(scope);

    if (!sdk) {
      script.remove();
      throw new Error('결제 모듈을 불러오지 못했습니다.');
    }

    return sdk;
  };

  return async () => {
    loading ??= appendScript().catch((error: unknown) => {
      loading = null;

      throw error;
    });

    return loading;
  };
};

/** SDK가 던진 오류·실패 응답의 code를 화면용 코드로. 원문 메시지는 쓰지 않는다 */
const toSdkErrorCode = (value: unknown): BillingErrorCode =>
  isRecord(value) && typeof value.code === 'string'
    ? resolveCallbackErrorCode(value.code)
    : BillingErrorCode.PAYMENT_FAILED;

/** 빈 값은 넘기지 않는다 (SDK 선택 인자) */
const buildCustomer = (request: BillingAuthRequest): PortOneIssueBillingKeyRequest['customer'] => {
  const customer: PortOneIssueBillingKeyRequest['customer'] = { customerId: request.customerKey };
  const email = request.customerEmail?.trim() ?? '';
  // 이름이 없는 계정(이메일 로그인 등)은 이메일 앞부분을 쓴다 — KG이니시스는 빌링키 결제에 구매자 이름이 필수다
  const name = request.customerName?.trim() || email.split('@')[0] || '';

  if (email !== '') {
    customer.email = email;
  }

  if (name !== '') {
    customer.fullName = name.slice(0, MAX_CUSTOMER_NAME_LENGTH);
  }

  if (request.customerPhone !== null) {
    customer.phoneNumber = request.customerPhone;
  }

  return customer;
};

/** 이동 없이 돌아온 응답의 빌링키 (실패 응답이거나 형식이 다르면 null) */
const readResolvedBillingKey = (response: unknown): string | null => {
  if (!isRecord(response) || typeof response.billingKey !== 'string') {
    return null;
  }

  const { billingKey } = response;

  return billingKey !== '' && billingKey.length <= MAX_BILLING_KEY_LENGTH ? billingKey : null;
};

/**
 * 웹 결제 시작: Store ID·채널 키 형식이 맞을 때만 포트원 결제창(빌링키 발급)을 연다.
 * redirectUrl은 현재 origin + pathname에 `?billing=return&interval=…&customerKey=…`를 붙인 주소이고, forceRedirect로
 * 결과를 항상 그 주소의 쿼리로 받는다. 이동 없이 resolve 되면 code가 있으면 실패로 reject 하고,
 * billingKey가 있으면 같은 복귀 주소로 직접 이동하며, 둘 다 없으면 PAYMENT_FAILED로 reject 한다. 빌링키·customerKey는 로그·오류 메시지에 넣지 않는다.
 */
export const createPortOneBillingAdapter = ({
  storeId,
  channelKey,
  getLocation,
  loadSdk,
  createUuid,
}: PortOneBillingDependencies): PortOneBillingApi => {
  const config = resolvePortOneClientConfig(storeId, channelKey);

  const getBillingCheckout = (): BillingCheckout => ({
    mode: BillingCheckoutMode.IN_APP,
    isReady: config !== null,
    subscribePageUrl: null,
  });

  const requestBillingAuth = async (request: BillingAuthRequest): Promise<void> => {
    if (config === null) {
      throw new BillingRequestError(BillingErrorCode.NOT_CONFIGURED);
    }

    if (!isValidCustomerKey(request.customerKey)) {
      throw new BillingRequestError(BillingErrorCode.INVALID_REQUEST);
    }

    let sdk: PortOneSdk;

    try {
      sdk = await loadSdk();
    } catch {
      throw new BillingRequestError(BillingErrorCode.NETWORK);
    }

    const location = getLocation();
    const redirectUrl = buildBillingReturnUrl(location.origin, location.pathname, request.interval, request.customerKey);
    let response: unknown;

    try {
      response = await sdk.requestIssueBillingKey({
        storeId: config.storeId,
        channelKey: config.channelKey,
        billingKeyMethod: PORTONE_BILLING_KEY_METHOD,
        issueId: createUuid().replace(HYPHEN_PATTERN, ''),
        issueName: resolveOrderName(request.interval),
        displayAmount: resolvePrice(request.interval),
        currency: PORTONE_DISPLAY_CURRENCY,
        customer: buildCustomer(request),
        redirectUrl,
        forceRedirect: true,
      });
    } catch (error) {
      throw new BillingRequestError(toSdkErrorCode(error));
    }

    // 실패 응답에도 billingKey가 붙을 수 있으므로 code를 먼저 본다
    if (isRecord(response) && response.code !== undefined && response.code !== null) {
      throw new BillingRequestError(toSdkErrorCode(response));
    }

    const billingKey = readResolvedBillingKey(response);

    if (billingKey === null) {
      // code도 빌링키도 없는 응답(undefined 포함): 결과를 알 수 없으므로 조용히 끝내지 않고 실패로 알린다
      throw new BillingRequestError(BillingErrorCode.PAYMENT_FAILED);
    }

    location.assign(appendBillingKey(redirectUrl, billingKey));
  };

  return { getBillingCheckout, requestBillingAuth };
};
