import { describe, expect, it } from 'vitest';
import { resolveRendererDevUrl } from '../src/main/RendererDevUrl';

const DEV_URL = 'http://localhost:5173';

describe('resolveRendererDevUrl (ELECTRON_RENDERER_URL 사용 여부)', () => {
  it('개발 실행(패키지 아님)이면 electron-vite가 주입한 dev 서버 URL을 쓴다', () => {
    expect(resolveRendererDevUrl(false, DEV_URL)).toBe(DEV_URL);
  });

  it('패키지된 앱은 환경 변수가 있어도 무시한다 (번들된 index.html을 loadFile)', () => {
    expect(resolveRendererDevUrl(true, DEV_URL)).toBeNull();
    expect(resolveRendererDevUrl(true, 'https://attacker.example')).toBeNull();
  });

  it.each([
    ['undefined', undefined],
    ['빈 문자열', ''],
  ])('값이 없으면(%s) null', (_name, value) => {
    expect(resolveRendererDevUrl(false, value)).toBeNull();
    expect(resolveRendererDevUrl(true, value)).toBeNull();
  });
});
