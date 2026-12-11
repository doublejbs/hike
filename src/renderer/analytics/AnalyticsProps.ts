/** 이벤트 속성 값 */
export type AnalyticsPropValue = string | number | boolean;
export type AnalyticsProps = Record<string, AnalyticsPropValue>;

const MAX_PROP_COUNT = 10;
const MAX_KEY_LENGTH = 40;
const MAX_STRING_LENGTH = 100;
const KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9]*$/;

/**
 * 속성 정리 (F34): 영문 키, 문자열(100자로 자름)·유한한 숫자·불리언만 남기고 최대 10개 (순수 함수 — 테스트 대상)
 */
export const sanitizeAnalyticsProps = (props: Record<string, unknown> | undefined): AnalyticsProps => {
  const result: AnalyticsProps = {};

  if (!props) {
    return result;
  }

  for (const [key, value] of Object.entries(props)) {
    if (Object.keys(result).length >= MAX_PROP_COUNT) {
      break;
    }

    if (key.length > MAX_KEY_LENGTH || !KEY_PATTERN.test(key)) {
      continue;
    }

    if (typeof value === 'string') {
      result[key] = value.slice(0, MAX_STRING_LENGTH);
    } else if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) {
      result[key] = value;
    }
  }

  return result;
};
