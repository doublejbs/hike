import { validateHttpsUrl } from '@shared/validation/InputValidator';

/** 새 탭이 앱 창(window.opener)에 접근하지 못하고 Referer도 보내지 않게 한다 */
const EXTERNAL_WINDOW_FEATURES = 'noopener,noreferrer';
const EXTERNAL_WINDOW_TARGET = '_blank';

/**
 * 데스크탑과 같은 검증기(https만, 2048자 이하, 사용자 정보 없음)를 통과한 링크를 새 탭으로 연다. 아니면 한글 메시지로 던진다.
 * (noopener라 window.open 반환값으로 팝업 차단 여부는 알 수 없다)
 */
export const openExternalLink = (url: unknown): void => {
  window.open(validateHttpsUrl(url), EXTERNAL_WINDOW_TARGET, EXTERNAL_WINDOW_FEATURES);
};
