import { describe, expect, it } from 'vitest';
import {
  buildPrivacyPolicyUrl,
  buildTrailTileBaseUrl,
  PRIVACY_POLICY_FILE_NAME,
  resolvePagePrivacyPolicyUrl,
  resolvePageTrailTileBaseUrl,
} from '@shared/validation/PublicSiteUrl';

describe('등산로 타일 기준 주소 (F17)', () => {
  it.each([
    ['origin만', 'https://ridgeline.example.app', 'https://ridgeline.example.app/trail-tiles/v1/'],
    ['하위 경로', 'https://example.app/ridgeline/', 'https://example.app/ridgeline/trail-tiles/v1/'],
  ])('데스크탑: %s', (_name, value, expected) => {
    expect(buildTrailTileBaseUrl(value)).toBe(expected);
  });

  it.each([
    ['undefined', undefined],
    ['빈 문자열', ''],
    ['http', 'http://ridgeline.example.app'],
    ['쿼리', 'https://ridgeline.example.app/?x=1'],
  ])('데스크탑: %s 값은 null', (_name, value) => {
    expect(buildTrailTileBaseUrl(value)).toBeNull();
  });

  it.each([
    ['앱 페이지', 'https://ridgeline.example.app/app/?code=abc#x', 'https://ridgeline.example.app/trail-tiles/v1/'],
    ['하위 경로 배포', 'https://example.app/ridgeline/app/index.html', 'https://example.app/ridgeline/trail-tiles/v1/'],
    ['로컬 dev 서버', 'https://localhost:5183/app/', 'https://localhost:5183/trail-tiles/v1/'],
  ])('웹: %s', (_name, pageUrl, expected) => {
    expect(resolvePageTrailTileBaseUrl(pageUrl)).toBe(expected);
  });

  it('웹: 페이지 주소가 URL이 아니면 null', () => {
    expect(resolvePageTrailTileBaseUrl('not a url')).toBeNull();
  });
});

describe('buildPrivacyPolicyUrl (데스크탑: VITE_PUBLIC_SITE_URL)', () => {
  it('처리방침 파일 이름은 웹 public의 Privacy.html', () => {
    expect(PRIVACY_POLICY_FILE_NAME).toBe('Privacy.html');
  });

  it.each([
    ['origin만', 'https://ridgeline.example.app', 'https://ridgeline.example.app/Privacy.html'],
    ['끝 슬래시', 'https://ridgeline.example.app/', 'https://ridgeline.example.app/Privacy.html'],
    ['앞뒤 공백', '  https://ridgeline.example.app/ \n', 'https://ridgeline.example.app/Privacy.html'],
    ['하위 경로', 'https://example.app/ridgeline', 'https://example.app/ridgeline/Privacy.html'],
    ['하위 경로 + 끝 슬래시', 'https://example.app/ridgeline/', 'https://example.app/ridgeline/Privacy.html'],
    ['포트', 'https://example.app:8443', 'https://example.app:8443/Privacy.html'],
  ])('%s → <값>/Privacy.html', (_name, value, expected) => {
    expect(buildPrivacyPolicyUrl(value)).toBe(expected);
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['숫자', 42],
    ['빈 문자열', ''],
    ['공백만', '   '],
    ['URL 아님', 'ridgeline.example.app'],
    ['http', 'http://ridgeline.example.app'],
    ['javascript:', 'javascript:alert(1)'],
    ['file:', 'file:///etc/passwd'],
    ['사용자 정보', 'https://user:pass@ridgeline.example.app'],
    ['쿼리', 'https://ridgeline.example.app/?x=1'],
    ['해시', 'https://ridgeline.example.app/#top'],
    ['너무 긴 URL', `https://ridgeline.example.app/${'a'.repeat(2100)}`],
  ])('%s 값은 null', (_name, value) => {
    expect(buildPrivacyPolicyUrl(value)).toBeNull();
  });
});

describe('resolvePagePrivacyPolicyUrl (웹: 앱 페이지 /app/ 기준 사이트 루트의 Privacy.html)', () => {
  it.each([
    ['앱 페이지', 'https://ridgeline.example.app/app/', 'https://ridgeline.example.app/Privacy.html'],
    ['app/index.html', 'https://ridgeline.example.app/app/index.html', 'https://ridgeline.example.app/Privacy.html'],
    ['끝 슬래시 없는 /app', 'https://ridgeline.example.app/app', 'https://ridgeline.example.app/Privacy.html'],
    [
      '쿼리·해시 무시',
      'https://ridgeline.example.app/app/?code=abc#x',
      'https://ridgeline.example.app/Privacy.html',
    ],
    ['하위 경로 배포', 'https://example.app/ridgeline/app/', 'https://example.app/ridgeline/Privacy.html'],
    ['로컬 dev 서버', 'https://localhost:5183/app/', 'https://localhost:5183/Privacy.html'],
  ])('%s', (_name, pageUrl, expected) => {
    expect(resolvePagePrivacyPolicyUrl(pageUrl)).toBe(expected);
  });

  it('페이지 주소가 URL이 아니면 null', () => {
    expect(resolvePagePrivacyPolicyUrl('not a url')).toBeNull();
  });
});
