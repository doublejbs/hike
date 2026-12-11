import { PortOneClientValueStatus } from './PortOneClientValueStatus';

/** 포트원 Store ID: `store-<uuid>` */
const STORE_ID_PATTERN = /^store-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 포트원 채널 키: `channel-key-<uuid>` */
const CHANNEL_KEY_PATTERN = /^channel-key-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 웹 결제창(requestIssueBillingKey)에 넘기는 공개 식별자 */
export interface PortOneClientConfig {
  storeId: string;
  channelKey: string;
}

const validateValue = (value: string | null | undefined, pattern: RegExp): PortOneClientValueStatus => {
  const trimmed = (value ?? '').trim();

  if (trimmed === '') {
    return PortOneClientValueStatus.MISSING;
  }

  return pattern.test(trimmed) ? PortOneClientValueStatus.OK : PortOneClientValueStatus.INVALID;
};

/** VITE_PORTONE_STORE_ID 검증 (결과에 값을 담지 않는다) */
export const validatePortOneStoreId = (value: string | null | undefined): PortOneClientValueStatus =>
  validateValue(value, STORE_ID_PATTERN);

/** VITE_PORTONE_CHANNEL_KEY 검증 (결과에 값을 담지 않는다) */
export const validatePortOneChannelKey = (value: string | null | undefined): PortOneClientValueStatus =>
  validateValue(value, CHANNEL_KEY_PATTERN);

/** 두 값이 모두 형식에 맞으면 앞뒤 공백을 뗀 설정, 아니면 null (결제 준비 안 됨) */
export const resolvePortOneClientConfig = (
  storeId: string | null | undefined,
  channelKey: string | null | undefined,
): PortOneClientConfig | null => {
  if (
    validatePortOneStoreId(storeId) !== PortOneClientValueStatus.OK ||
    validatePortOneChannelKey(channelKey) !== PortOneClientValueStatus.OK
  ) {
    return null;
  }

  return { storeId: (storeId ?? '').trim(), channelKey: (channelKey ?? '').trim() };
};
