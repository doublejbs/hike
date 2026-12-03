const UUID_BYTE_LENGTH = 16;
const HEX_RADIX = 16;
const BYTE_HEX_LENGTH = 2;
/** 8-4-4-4-12 자리 구분 위치 (16진수 문자 기준) */
const GROUP_BOUNDARIES = [8, 12, 16, 20];
const VERSION_BYTE_INDEX = 6;
const VARIANT_BYTE_INDEX = 8;
const UNAVAILABLE_MESSAGE = '고유 ID를 만들 수 없는 환경입니다.';

/** 난수 원천 (Web Crypto 중 쓰는 부분). 테스트에서 가짜로 바꾼다 */
export interface RandomSource {
  randomUUID?: () => string;
  getRandomValues?: (array: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
}

const formatUuid = (bytes: Uint8Array): string => {
  const hex = Array.from(bytes, (byte) => byte.toString(HEX_RADIX).padStart(BYTE_HEX_LENGTH, '0')).join('');
  const groups: string[] = [];
  let start = 0;

  for (const end of [...GROUP_BOUNDARIES, hex.length]) {
    groups.push(hex.slice(start, end));
    start = end;
  }

  return groups.join('-');
};

/**
 * UUID v4. `crypto.randomUUID`를 쓰고, 없으면(보안 컨텍스트가 아니거나 오래된 브라우저) `crypto.getRandomValues`로 만든다.
 * 둘 다 없으면 한글 메시지로 던진다.
 */
export const createUuid = (source: RandomSource | undefined = globalThis.crypto): string => {
  if (source?.randomUUID) {
    return source.randomUUID();
  }

  if (!source?.getRandomValues) {
    throw new Error(UNAVAILABLE_MESSAGE);
  }

  const bytes = source.getRandomValues(new Uint8Array(UUID_BYTE_LENGTH));

  // RFC 9562: 버전 4(0100), 변형 10xx
  bytes[VERSION_BYTE_INDEX] = ((bytes[VERSION_BYTE_INDEX] ?? 0) & 0x0f) | 0x40;
  bytes[VARIANT_BYTE_INDEX] = ((bytes[VARIANT_BYTE_INDEX] ?? 0) & 0x3f) | 0x80;

  return formatUuid(bytes);
};
