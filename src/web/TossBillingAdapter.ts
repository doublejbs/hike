import { BillingCallbackKind } from '@shared/billing/BillingCallbackKind';
import { buildBillingReturnUrl, resolveCallbackErrorCode } from '@shared/billing/BillingCallback';
import type { BillingAuthRequest, BillingCheckout } from '@shared/billing/BillingCheckout';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { BillingRequestError } from '@shared/billing/BillingRequestError';
import { isValidCustomerKey } from '@shared/billing/CustomerKeyRule';
import { validateTossClientKey } from '@shared/billing/TossClientKey';
import { TossClientKeyStatus } from '@shared/billing/TossClientKeyStatus';
import type { HikeApi } from '@shared/ipc/HikeApi';
import { isRecord } from '@shared/util/TypeGuard';

/** 토스페이먼츠 JS SDK v2 (공식 문서 sdk/v2/js/environment 의 스크립트 주소). 버전 고정·SRI 해시는 제공되지 않는다 */
export const TOSS_SDK_URL = 'https://js.tosspayments.com/v2/standard';
/** 자동결제(빌링)에 등록할 결제수단 — 카드 (공식 문서 sdk/v2/js/payment 의 requestBillingAuth 예시 값) */
export const TOSS_BILLING_METHOD = 'CARD';
/** customerName 최대 길이 (공식 문서) */
const MAX_CUSTOMER_NAME_LENGTH = 100;

/** requestBillingAuth 인자 (SDK v2 결제창 billingAuthRequest 중 쓰는 것만) */
export interface TossBillingAuthParams {
  method: string;
  successUrl: string;
  failUrl: string;
  customerEmail?: string;
  customerName?: string;
}

/** SDK가 window.TossPayments로 노출하는 함수 중 쓰는 부분 */
export type TossPaymentsFactory = (clientKey: string) => {
  payment: (options: { customerKey: string }) => {
    requestBillingAuth: (params: TossBillingAuthParams) => Promise<unknown>;
  };
};

/** SDK를 불러와 TossPayments 함수를 돌려준다. 실패하면 reject */
export type TossSdkLoader = () => Promise<TossPaymentsFactory>;

/** 어댑터가 쓰는 window.location 부분 */
interface TossBillingLocation {
  readonly origin: string;
  readonly pathname: string;
}

interface TossBillingDependencies {
  /** VITE_TOSS_CLIENT_KEY (빌드 시 치환된 값) */
  clientKey: string | undefined;
  getLocation: () => TossBillingLocation;
  loadSdk: TossSdkLoader;
}

type TossBillingApi = Pick<HikeApi, 'getBillingCheckout' | 'requestBillingAuth'>;

/** 스크립트가 남긴 전역에서 TossPayments 함수를 꺼낸다 */
const readFactory = (scope: object): TossPaymentsFactory | null => {
  const factory: unknown = Reflect.get(scope, 'TossPayments');

  return typeof factory === 'function' ? (factory as TossPaymentsFactory) : null;
};

interface ScriptHost {
  document: Pick<Document, 'createElement' | 'head'>;
  /** 스크립트가 TossPayments를 붙이는 전역 (브라우저: window) */
  scope: object;
}

/**
 * 결제를 시작할 때 처음 한 번 SDK 스크립트를 붙인다(앱 시작 시에는 불러오지 않는다).
 * 이미 불러왔으면 그대로 쓰고, 불러오기에 실패하면 다음 시도에서 다시 붙인다.
 */
export const createScriptTossSdkLoader = ({ document, scope }: ScriptHost): TossSdkLoader => {
  let loading: Promise<TossPaymentsFactory> | null = null;

  const appendScript = async (): Promise<TossPaymentsFactory> => {
    const existing = readFactory(scope);

    if (existing) {
      return existing;
    }

    const script = document.createElement('script');

    script.src = TOSS_SDK_URL;
    script.async = true;

    await new Promise<void>((resolve, reject) => {
      script.addEventListener('load', () => resolve(), { once: true });
      script.addEventListener('error', () => reject(new Error('결제 모듈을 불러오지 못했습니다.')), { once: true });
      document.head.append(script);
    });

    const factory = readFactory(scope);

    if (!factory) {
      script.remove();
      throw new Error('결제 모듈을 불러오지 못했습니다.');
    }

    return factory;
  };

  return async () => {
    loading ??= appendScript().catch((error: unknown) => {
      loading = null;

      throw error;
    });

    return loading;
  };
};

/** SDK가 던진 오류의 코드(USER_CANCEL 등)를 화면용 코드로. 원문 메시지는 쓰지 않는다 */
const toSdkErrorCode = (error: unknown): BillingErrorCode =>
  isRecord(error) && typeof error.code === 'string'
    ? resolveCallbackErrorCode(error.code)
    : BillingErrorCode.PAYMENT_FAILED;

/** 빈 값은 넘기지 않는다 (SDK 선택 인자) */
const buildCustomerFields = (request: BillingAuthRequest): Pick<TossBillingAuthParams, 'customerEmail' | 'customerName'> => {
  const fields: Pick<TossBillingAuthParams, 'customerEmail' | 'customerName'> = {};
  const email = request.customerEmail?.trim() ?? '';
  const name = request.customerName?.trim() ?? '';

  if (email !== '') {
    fields.customerEmail = email;
  }

  if (name !== '') {
    fields.customerName = name.slice(0, MAX_CUSTOMER_NAME_LENGTH);
  }

  return fields;
};

/**
 * 웹 결제 시작: 클라이언트 키(test_ck_·live_ck_)가 맞을 때만 결제창을 연다.
 * successUrl·failUrl은 현재 origin + pathname에 `?billing=success|fail&interval=…`를 붙인 주소다.
 * authKey·customerKey는 로그·오류 메시지에 넣지 않는다.
 */
export const createTossBillingAdapter = ({
  clientKey,
  getLocation,
  loadSdk,
}: TossBillingDependencies): TossBillingApi => {
  const isReady = validateTossClientKey(clientKey) === TossClientKeyStatus.OK;

  const getBillingCheckout = (): BillingCheckout => ({
    mode: BillingCheckoutMode.IN_APP,
    isReady,
    subscribePageUrl: null,
  });

  const requestBillingAuth = async (request: BillingAuthRequest): Promise<void> => {
    if (!isReady || clientKey === undefined) {
      throw new BillingRequestError(BillingErrorCode.NOT_CONFIGURED);
    }

    if (!isValidCustomerKey(request.customerKey)) {
      throw new BillingRequestError(BillingErrorCode.INVALID_REQUEST);
    }

    let factory: TossPaymentsFactory;

    try {
      factory = await loadSdk();
    } catch {
      throw new BillingRequestError(BillingErrorCode.NETWORK);
    }

    const { origin, pathname } = getLocation();

    try {
      await factory(clientKey.trim())
        .payment({ customerKey: request.customerKey })
        .requestBillingAuth({
          method: TOSS_BILLING_METHOD,
          successUrl: buildBillingReturnUrl(origin, pathname, BillingCallbackKind.SUCCESS, request.interval),
          failUrl: buildBillingReturnUrl(origin, pathname, BillingCallbackKind.FAIL, request.interval),
          ...buildCustomerFields(request),
        });
    } catch (error) {
      throw new BillingRequestError(toSdkErrorCode(error));
    }
  };

  return { getBillingCheckout, requestBillingAuth };
};
