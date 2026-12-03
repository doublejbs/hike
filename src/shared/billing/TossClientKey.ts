import { TossClientKeyStatus } from './TossClientKeyStatus';

/** API 개별 연동 클라이언트 키: test_ck_·live_ck_ + 영숫자, 전체 20–200자 */
const CLIENT_KEY_PATTERN = /^(?:test|live)_ck_[A-Za-z0-9]+$/;
const MIN_KEY_LENGTH = 20;
const MAX_KEY_LENGTH = 200;
/** 시크릿 키(API 개별 연동 _sk_, 결제위젯 _gsk_) 표지 */
const SECRET_MARKERS = ['_sk_', '_gsk_'];

/**
 * VITE_TOSS_CLIENT_KEY를 검증한다. 결과에는 키 값을 담지 않는다.
 * 시크릿 키 표지는 형식 검사보다 먼저 본다 (형식이 어긋나도 VITE_* 치환으로 번들에 남으므로).
 * 결제위젯 클라이언트 키(test_gck_·live_gck_)는 자동결제에 쓸 수 없어 INVALID.
 */
export const validateTossClientKey = (value: string | null | undefined): TossClientKeyStatus => {
  const raw = value ?? '';

  if (SECRET_MARKERS.some((marker) => raw.includes(marker))) {
    return TossClientKeyStatus.SECRET_KEY;
  }

  const key = raw.trim();

  if (key === '') {
    return TossClientKeyStatus.MISSING;
  }

  if (key.length < MIN_KEY_LENGTH || key.length > MAX_KEY_LENGTH || !CLIENT_KEY_PATTERN.test(key)) {
    return TossClientKeyStatus.INVALID;
  }

  return TossClientKeyStatus.OK;
};
