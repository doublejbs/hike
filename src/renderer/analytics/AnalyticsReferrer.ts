/** 웹 주소와 안드로이드 앱이 넘기는 주소(android-app://패키지)만 받는다 */
const REFERRER_PROTOCOLS = ['http:', 'https:', 'android-app:'];
const MAX_REFERRER_HOST_LENGTH = 100;

/**
 * 직전 사이트의 도메인만 뽑는다 (F34). 경로·검색어·포트는 버린다.
 * 직전 사이트가 없거나 우리 사이트 안에서 옮겨 왔거나 읽을 수 없으면 빈 문자열 (순수 함수 — 테스트 대상)
 */
export const readReferrerHost = (referrer: string, ownHost: string): string => {
  let url: URL;

  try {
    url = new URL(referrer);
  } catch {
    return '';
  }

  if (!REFERRER_PROTOCOLS.includes(url.protocol)) {
    return '';
  }

  const host = url.hostname.toLowerCase();

  if (host === ownHost.toLowerCase()) {
    return '';
  }

  return host.slice(0, MAX_REFERRER_HOST_LENGTH);
};
