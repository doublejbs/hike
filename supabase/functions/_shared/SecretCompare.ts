/**
 * 상수 시간 문자열 비교: 길이가 달라도 기대값 길이만큼 끝까지 비교한다.
 * 걸리는 시간은 기대값(비밀) 길이에만 달려 있고 입력 내용과는 무관하다.
 * 웹훅 서명(PortOneWebhookSignature)과 크론 비밀(billing-renew) 비교에 쓴다.
 */
export const isEqualConstantTime = (expected: string, actual: string): boolean => {
  let difference = expected.length ^ actual.length;

  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ (actual.charCodeAt(index) || 0);
  }

  return difference === 0;
};
