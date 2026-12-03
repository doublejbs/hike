/** 로그인 화면의 개인정보처리방침 링크 판단 (훅·뷰와 떼어 node 환경에서 테스트한다) */

/** 주소가 있으면 링크를 보인다 (null·빈 문자열이면 숨긴다) */
export const hasPrivacyPolicyUrl = (url: string | null): url is string => url !== null && url !== '';

/** 주소가 있으면 기존 외부 링크 통로(데스크탑: 기본 브라우저, 웹: noopener·noreferrer 새 탭)로 연다. 실패는 경고만 남기고 던지지 않는다 */
export const openPrivacyPolicy = async (
  url: string | null,
  openExternal: (url: string) => Promise<void>,
): Promise<void> => {
  if (!hasPrivacyPolicyUrl(url)) {
    return;
  }

  try {
    await openExternal(url);
  } catch (error) {
    console.warn('[RIDGELINE] 개인정보처리방침을 열지 못했습니다.', error);
  }
};
