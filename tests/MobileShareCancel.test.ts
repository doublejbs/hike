import { describe, expect, it } from 'vitest';
import { isShareCancelledError } from '@mobile/util/ShareCancel';

describe('isShareCancelledError (공유 시트 닫힘 판정)', () => {
  it('플러그인의 "Share canceled" 오류는 취소로 본다 (대소문자·cancelled 철자 무관)', () => {
    for (const message of ['Share canceled', 'share cancelled', 'SHARE CANCELED', 'Share Cancelled']) {
      expect(isShareCancelledError(new Error(message))).toBe(true);
    }
  });

  it('message가 있는 객체(Capacitor 플러그인 오류)도 판정한다', () => {
    expect(isShareCancelledError({ message: 'Share canceled', code: 'UNKNOWN' })).toBe(true);
    expect(isShareCancelledError({ message: 'share cancelled' })).toBe(true);
  });

  it('다른 오류는 취소가 아니다', () => {
    expect(isShareCancelledError(new Error('Unable to write file'))).toBe(false);
    expect(isShareCancelledError(new Error(''))).toBe(false);
    expect(isShareCancelledError({ message: 42 })).toBe(false);
  });

  it('오류·message 문자열이 없는 값은 취소가 아니다', () => {
    for (const value of [undefined, null, 0, 42, true, {}, []]) {
      expect(isShareCancelledError(value)).toBe(false);
    }
  });
});
