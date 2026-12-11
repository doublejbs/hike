/**
 * 비로그인 방문자에게 "베타 기간 Plus 무료"를 알릴지.
 * 베타 개방 여부(app_settings.beta_open)는 로그인한 계정만 읽을 수 있어, 비로그인 화면은 이 값으로 안내한다.
 * 베타를 끌 때는 DB 값(update public.app_settings set beta_open = false)과 함께 이 값을 false로 바꾸고
 * 소개 페이지(src/web/about/index.html)의 베타 문구도 지운 뒤 배포한다.
 */
export const IS_BETA_PROMOTED = true;
