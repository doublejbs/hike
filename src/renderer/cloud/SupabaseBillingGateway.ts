import type { BillingCheckout } from '@shared/billing/BillingCheckout';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { normalizeBillingErrorCode } from '@shared/billing/BillingErrorMessage';
import { BillingRequestError } from '@shared/billing/BillingRequestError';
import { isValidCustomerKey } from '@shared/billing/CustomerKeyRule';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { classifyCloudError } from '@shared/cloud/CloudErrorMessage';
import { isRecord } from '@shared/util/TypeGuard';
import { BillingFunction } from './BillingFunction';
import type { BillingGateway } from './BillingGateway';

/** supabase-js functions.invoke 중 쓰는 부분 (SupabaseClient가 구조적으로 만족한다) */
export interface BillingFunctionsClient {
  functions: {
    invoke: (
      functionName: string,
      options: { body: Record<string, unknown> },
    ) => Promise<{ data: unknown; error: unknown }>;
  };
}

/** functions-js 오류 이름 (@supabase/functions-js types) */
const HTTP_ERROR_NAME = 'FunctionsHttpError';
const FETCH_ERROR_NAME = 'FunctionsFetchError';
const UNAUTHORIZED_STATUS = 401;

/** 오류 응답(Response)의 본문 `{ code }`를 읽는다. 읽지 못하면 null */
const readResponseCode = async (response: unknown): Promise<unknown> => {
  if (!isRecord(response) || typeof response.json !== 'function') {
    return null;
  }

  try {
    const body: unknown = await (response.json as () => Promise<unknown>).call(response);

    return isRecord(body) ? body.code : null;
  } catch {
    return null;
  }
};

/**
 * functions.invoke 실패를 BillingErrorCode로 바꾼다.
 * - FunctionsHttpError(비-2xx): context(Response) 본문의 `{ code }`. 해석할 수 없으면 401은 UNAUTHORIZED, 그 밖은 UNKNOWN.
 * - FunctionsFetchError·fetch 예외: NETWORK.
 * - 그 밖(Relay 오류 등): UNKNOWN. 원문 메시지는 쓰지 않는다.
 */
export const readBillingErrorCode = async (error: unknown): Promise<BillingErrorCode> => {
  if (!isRecord(error)) {
    return BillingErrorCode.UNKNOWN;
  }

  if (error.name === HTTP_ERROR_NAME) {
    const response = error.context;
    const code = normalizeBillingErrorCode(await readResponseCode(response));

    if (code !== BillingErrorCode.UNKNOWN) {
      return code;
    }

    return isRecord(response) && response.status === UNAUTHORIZED_STATUS
      ? BillingErrorCode.UNAUTHORIZED
      : BillingErrorCode.UNKNOWN;
  }

  if (error.name === FETCH_ERROR_NAME || classifyCloudError(error) === CloudErrorKind.NETWORK) {
    return BillingErrorCode.NETWORK;
  }

  return BillingErrorCode.UNKNOWN;
};

/** 함수를 부르고 성공 본문을 돌려준다. 실패는 BillingRequestError */
const invokeBilling = async (
  client: BillingFunctionsClient,
  name: BillingFunction,
  body: Record<string, unknown>,
): Promise<unknown> => {
  let result: { data: unknown; error: unknown };

  try {
    result = await client.functions.invoke(name, { body });
  } catch (error) {
    throw new BillingRequestError(await readBillingErrorCode(error));
  }

  if (result.error) {
    throw new BillingRequestError(await readBillingErrorCode(result.error));
  }

  return result.data;
};

/** `{ ok: true }`가 아니면 해석할 수 없는 응답 */
const assertOk = (data: unknown): void => {
  if (!isRecord(data) || data.ok !== true) {
    throw new BillingRequestError(BillingErrorCode.UNKNOWN);
  }
};

/** supabase-js(functions.invoke) 결제 게이트웨이. 금액은 보내지 않는다(주기만) */
export const createSupabaseBillingGateway = (client: BillingFunctionsClient): BillingGateway => ({
  prepare: async (interval) => {
    const data = await invokeBilling(client, BillingFunction.PREPARE, { interval });

    if (!isRecord(data) || typeof data.customerKey !== 'string' || !isValidCustomerKey(data.customerKey)) {
      throw new BillingRequestError(BillingErrorCode.UNKNOWN);
    }

    return { customerKey: data.customerKey };
  },
  confirm: async ({ billingKey, customerKey, interval }) => {
    assertOk(await invokeBilling(client, BillingFunction.CONFIRM, { billingKey, customerKey, interval }));
  },
  cancel: async () => {
    assertOk(await invokeBilling(client, BillingFunction.CANCEL, {}));
  },
  resume: async () => {
    assertOk(await invokeBilling(client, BillingFunction.RESUME, {}));
  },
});

/**
 * 플랫폼에 맞는 결제 게이트웨이. 결제창을 앱 안에서 여는 웹(IN_APP)만 만든다.
 * 데스크탑(EXTERNAL_SITE)은 null — 패키지 앱은 file:// origin(null)이라 Edge Function CORS를 통과할 수 없고,
 * 구독·해지·재개는 웹 구독 화면에서 한다(데스크탑은 구독 상태를 읽기만 한다).
 */
export const createPlatformBillingGateway = (
  checkout: BillingCheckout,
  client: BillingFunctionsClient,
): BillingGateway | null =>
  checkout.mode === BillingCheckoutMode.IN_APP ? createSupabaseBillingGateway(client) : null;
