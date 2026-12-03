/** 2^32. 부호 없는 32비트 정수를 [0, 1)로 바꿀 때 나눈다 */
export const UINT32_RANGE = 4_294_967_296;

/** 해시 누적 초기값 */
export const HASH_SEED = 0x811c9dc5;

const MURMUR_C1 = 0xcc9e2d51;
const MURMUR_C2 = 0x1b873593;
const MURMUR_STEP_MULTIPLIER = 5;
const MURMUR_STEP_ADDEND = 0xe6546b64;
const FMIX_C1 = 0x85ebca6b;
const FMIX_C2 = 0xc2b2ae35;

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

const rotateLeft = (value: number, bits: number): number => (value << bits) | (value >>> (32 - bits));

/** 누적 해시에 32비트 정수 하나를 섞는다 (MurmurHash3 본문 단계). 정수가 아닌 값은 32비트로 잘린다 */
export const combineHash32 = (hash: number, value: number): number => {
  let k = Math.imul(value | 0, MURMUR_C1);

  k = rotateLeft(k, 15);
  k = Math.imul(k, MURMUR_C2);

  const mixed = rotateLeft(hash ^ k, 13);

  return (Math.imul(mixed, MURMUR_STEP_MULTIPLIER) + MURMUR_STEP_ADDEND) | 0;
};

/** 누적 해시를 마무리해 부호 없는 32비트 정수로 만든다 (MurmurHash3 fmix32) */
export const finalizeHash32 = (hash: number): number => {
  let h = hash ^ (hash >>> 16);

  h = Math.imul(h, FMIX_C1);
  h ^= h >>> 13;
  h = Math.imul(h, FMIX_C2);
  h ^= h >>> 16;

  return h >>> 0;
};

/** 정수 값들로 결정되는 부호 없는 32비트 해시 */
export const mixHash32 = (...values: number[]): number =>
  finalizeHash32(values.reduce((hash, value) => combineHash32(hash, value), HASH_SEED));

/** 정수 값들로 결정되는 [0, 1) 난수 */
export const hashToUnit = (...values: number[]): number => mixHash32(...values) / UINT32_RANGE;
