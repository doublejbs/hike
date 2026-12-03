/** 데스크탑이 여는 웹 구독 화면 주소의 표지 쿼리 (`?subscribe=1`) */
export const SUBSCRIBE_PARAM = 'subscribe';
export const SUBSCRIBE_PARAM_VALUE = '1';

const parseUrl = (text: string): URL | null => {
  try {
    return new URL(text);
  } catch {
    return null;
  }
};

/** 주소에 `subscribe=1`이 있는지 */
export const hasSubscribeParam = (url: string): boolean =>
  parseUrl(url)?.searchParams.get(SUBSCRIBE_PARAM) === SUBSCRIBE_PARAM_VALUE;

/** subscribe 쿼리만 지운 URL (다른 쿼리·해시 유지). 지울 것이 없거나 URL이 아니면 입력 그대로 */
export const stripSubscribeParam = (url: string): string => {
  const parsed = parseUrl(url);

  if (parsed === null || !parsed.searchParams.has(SUBSCRIBE_PARAM)) {
    return url;
  }

  parsed.searchParams.delete(SUBSCRIBE_PARAM);

  return parsed.toString();
};
