const HEX_RADIX = 16;
const BYTE_HEX_LENGTH = 2;

/**
 * 문자열의 SHA-256 16진수 해시. Web Crypto(`globalThis.crypto.subtle`)를 쓴다 — 브라우저 보안 컨텍스트와 Node 20+(Electron main)에서 사용 가능.
 * subtle이 없으면(보안 컨텍스트가 아님) null — 호출자는 캐시 키 없이(캐시 없이) 계속한다.
 */
export const computeSha256Hex = async (text: string): Promise<string | null> => {
  const subtle = globalThis.crypto?.subtle;

  if (!subtle) {
    return null;
  }

  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));

  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(HEX_RADIX).padStart(BYTE_HEX_LENGTH, '0'),
  ).join('');
};
