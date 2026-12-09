/** 한 번에 String.fromCharCode에 넘기는 바이트 수 (인자 수 한도를 넘지 않게) */
const CHUNK_SIZE = 0x8000;

/** 바이트 → base64 (Capacitor Filesystem은 바이너리를 base64 문자열로 주고받는다) */
export const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = '';

  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK_SIZE));
  }

  return btoa(binary);
};

/** base64 → 바이트. data URL 머리(`data:...;base64,`)가 붙어 있으면 떼고 읽는다. 형식이 틀리면 오류 */
export const base64ToBytes = (base64: string): Uint8Array => {
  const commaIndex = base64.startsWith('data:') ? base64.indexOf(',') : -1;
  const binary = atob(commaIndex >= 0 ? base64.slice(commaIndex + 1) : base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
};
