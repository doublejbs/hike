/**
 * renderer를 불러올 dev 서버 URL. 개발 실행이면 electron-vite가 주입한 `ELECTRON_RENDERER_URL`을 쓰고,
 * 패키지된 앱은 이 환경 변수가 있어도 무시한다(외부에서 넣은 URL을 불러오거나 그 origin을 신뢰하지 않게) — 그때는 null.
 * electron을 import하지 않는 순수 함수 (테스트 대상).
 */
export const resolveRendererDevUrl = (isPackaged: boolean, envValue: string | undefined): string | null => {
  if (isPackaged || !envValue) {
    return null;
  }

  return envValue;
};
