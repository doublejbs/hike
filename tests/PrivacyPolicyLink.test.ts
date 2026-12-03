import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasPrivacyPolicyUrl, openPrivacyPolicy } from '@renderer/ui/account/PrivacyPolicyLink';

const PRIVACY_URL = 'https://ridgeline.example.app/Privacy.html';

describe('로그인 화면 개인정보처리방침 링크', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('주소가 있으면 링크를 보이고, null·빈 문자열이면 숨긴다', () => {
    expect(hasPrivacyPolicyUrl(PRIVACY_URL)).toBe(true);
    expect(hasPrivacyPolicyUrl(null)).toBe(false);
    expect(hasPrivacyPolicyUrl('')).toBe(false);
  });

  it('클릭하면 기존 외부 링크 통로(openExternal)로 그 주소를 연다', async () => {
    const openExternal = vi.fn(async () => undefined);

    await openPrivacyPolicy(PRIVACY_URL, openExternal);

    expect(openExternal).toHaveBeenCalledExactlyOnceWith(PRIVACY_URL);
  });

  it('주소가 없으면 열지 않는다', async () => {
    const openExternal = vi.fn(async () => undefined);

    await openPrivacyPolicy(null, openExternal);

    expect(openExternal).not.toHaveBeenCalled();
  });

  it('열기가 실패해도 던지지 않고 경고만 남긴다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const openExternal = vi.fn(async () => {
      throw new Error('허용되지 않은 URL');
    });

    await expect(openPrivacyPolicy(PRIVACY_URL, openExternal)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
