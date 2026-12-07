import { describe, expect, it } from 'vitest';
import { AuthProvider } from '@shared/cloud/AuthProvider';
import { DEFAULT_AUTH_PROVIDERS, parseAuthProviders, parseCloudConfig } from '@shared/cloud/CloudConfig';
import { CloudConfigIssue } from '@shared/cloud/CloudConfigIssue';
import { resolveCloudOrigin } from '@shared/cloud/CloudEnvOrigin';
import {
  PROVIDER_CONTINUE_LABELS,
  PROVIDER_LABELS,
  PROVIDER_MONOGRAMS,
} from '@renderer/ui/account/ProviderLabel';

const VALID_KEY = 'sb_publishable_abcdefghijklmnopqrstuvwxyz';
const VALID_URL = 'https://proj.supabase.co';

describe('parseCloudConfig', () => {
  it('올바른 설정은 origin·키·기본 공급자를 돌려준다', () => {
    const result = parseCloudConfig({ url: VALID_URL, anonKey: VALID_KEY });

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.config).toEqual({
        origin: 'https://proj.supabase.co',
        anonKey: VALID_KEY,
        providers: [AuthProvider.GOOGLE, AuthProvider.KAKAO],
      });
    }
  });

  it('끝의 슬래시·앞뒤 공백은 허용하고 origin만 쓴다', () => {
    const result = parseCloudConfig({ url: '  https://proj.supabase.co/ ', anonKey: ` ${VALID_KEY}\n` });

    expect(result.ok && result.config.origin).toBe('https://proj.supabase.co');
    expect(result.ok && result.config.anonKey).toBe(VALID_KEY);
  });

  it('로컬 Supabase용 http://127.0.0.1·localhost는 포트와 함께 허용한다', () => {
    const loopback = parseCloudConfig({ url: 'http://127.0.0.1:54321', anonKey: VALID_KEY });
    const localhost = parseCloudConfig({ url: 'http://localhost:54321/', anonKey: VALID_KEY });

    expect(loopback.ok && loopback.config.origin).toBe('http://127.0.0.1:54321');
    expect(localhost.ok && localhost.config.origin).toBe('http://localhost:54321');
  });

  it('https 포트는 허용한다', () => {
    const result = parseCloudConfig({ url: 'https://db.example.com:8443', anonKey: VALID_KEY });

    expect(result.ok && result.config.origin).toBe('https://db.example.com:8443');
  });

  it('값이 없으면 빠진 변수를 모두 알려 준다', () => {
    expect(parseCloudConfig({})).toEqual({
      ok: false,
      issues: [CloudConfigIssue.MISSING_URL, CloudConfigIssue.MISSING_ANON_KEY],
    });
    expect(parseCloudConfig({ url: '   ', anonKey: '' })).toEqual({
      ok: false,
      issues: [CloudConfigIssue.MISSING_URL, CloudConfigIssue.MISSING_ANON_KEY],
    });
  });

  it.each([
    'http://proj.supabase.co',
    'http://192.168.0.10:54321',
    'ftp://proj.supabase.co',
    'javascript:alert(1)',
    'proj.supabase.co',
    'https://proj.supabase.co/rest/v1',
    'https://proj.supabase.co/?x=1',
    'https://proj.supabase.co?',
    'https://proj.supabase.co/#frag',
    'https://user:pass@proj.supabase.co',
    'https://user@proj.supabase.co',
    'not a url',
  ])('잘못된 URL은 거부한다: %s', (url) => {
    expect(parseCloudConfig({ url, anonKey: VALID_KEY })).toEqual({
      ok: false,
      issues: [CloudConfigIssue.INVALID_URL],
    });
  });

  it('지나치게 긴 URL은 거부한다', () => {
    const url = `https://${'a'.repeat(3000)}.supabase.co`;

    expect(parseCloudConfig({ url, anonKey: VALID_KEY }).ok).toBe(false);
  });

  it.each([
    'short',
    'a'.repeat(19),
    'a'.repeat(4097),
    'abcdefghij klmnopqrstuvwxyz',
    'abcdefghij\tklmnopqrstuvwxyz',
  ])('잘못된 키는 거부한다', (anonKey) => {
    expect(parseCloudConfig({ url: VALID_URL, anonKey })).toEqual({
      ok: false,
      issues: [CloudConfigIssue.INVALID_ANON_KEY],
    });
  });

  it('키 길이 경계 20·4096자는 허용한다', () => {
    expect(parseCloudConfig({ url: VALID_URL, anonKey: 'a'.repeat(20) }).ok).toBe(true);
    expect(parseCloudConfig({ url: VALID_URL, anonKey: 'a'.repeat(4096) }).ok).toBe(true);
  });

  it('공급자 설정을 정리해 담는다', () => {
    const result = parseCloudConfig({ url: VALID_URL, anonKey: VALID_KEY, providers: 'github' });

    expect(result.ok && result.config.providers).toEqual([AuthProvider.GITHUB]);
  });
});

/** 서명 없는 테스트용 JWT (header.payload.signature, base64url) */
const createJwt = (payload: Record<string, unknown>): string => {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.c2lnbmF0dXJlLXNpZ25hdHVyZQ`;
};

describe('parseCloudConfig — 비밀 키 거부', () => {
  it('sb_secret_ 키는 SECRET_KEY 사유로 거부하고 키 값을 결과에 담지 않는다', () => {
    const secret = 'sb_secret_abcdefghijklmnopqrstuvwxyz';
    const result = parseCloudConfig({ url: VALID_URL, anonKey: secret });

    expect(result).toEqual({ ok: false, issues: [CloudConfigIssue.SECRET_KEY] });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('role이 anon이 아닌 JWT(service_role)는 SECRET_KEY 사유로 거부한다', () => {
    const result = parseCloudConfig({
      url: VALID_URL,
      anonKey: createJwt({ role: 'service_role', iss: 'supabase' }),
    });

    expect(result).toEqual({ ok: false, issues: [CloudConfigIssue.SECRET_KEY] });
  });

  it('role이 없는 JWT도 anon이 아니므로 거부한다', () => {
    const result = parseCloudConfig({ url: VALID_URL, anonKey: createJwt({ iss: 'supabase' }) });

    expect(result.ok).toBe(false);
  });

  it('role이 anon인 JWT, sb_publishable_ 키, JWT 형식이 아닌 일반 문자열은 허용한다', () => {
    for (const anonKey of [
      createJwt({ role: 'anon', iss: 'supabase' }),
      VALID_KEY,
      'plain-anon-key-0123456789',
      'a.b.c-but-not-really-a-jwt-value',
    ]) {
      expect(parseCloudConfig({ url: VALID_URL, anonKey }).ok).toBe(true);
    }
  });

  it('값 안 어디에든 sb_secret_·service_role JWT가 있으면 형식 오류가 아니라 SECRET_KEY로 분류한다', () => {
    const serviceRole = createJwt({ role: 'service_role', iss: 'supabase' });

    for (const anonKey of [
      'Bearer sb_secret_abcdefghijklmnopqrstuvwxyz',
      'prefix-sb_secret_abcdefghijklmnopqrstuvwxyz',
      `Bearer ${serviceRole}`,
      `'${serviceRole}'`,
    ]) {
      const result = parseCloudConfig({ url: VALID_URL, anonKey });

      expect(result).toEqual({ ok: false, issues: [CloudConfigIssue.SECRET_KEY] });
      expect(JSON.stringify(result)).not.toContain(anonKey.trim());
    }
  });

  it('Bearer 가 붙은 anon JWT는 비밀 키가 아니라 형식 오류(INVALID)다', () => {
    const result = parseCloudConfig({ url: VALID_URL, anonKey: `Bearer ${createJwt({ role: 'anon' })}` });

    expect(result).toEqual({ ok: false, issues: [CloudConfigIssue.INVALID_ANON_KEY] });
  });

  it('빌드 설정의 CSP origin도 비밀 키면 구하지 않는다', () => {
    expect(
      resolveCloudOrigin({
        VITE_SUPABASE_URL: VALID_URL,
        VITE_SUPABASE_ANON_KEY: createJwt({ role: 'service_role' }),
      }),
    ).toBeUndefined();
    expect(resolveCloudOrigin({ VITE_SUPABASE_URL: VALID_URL, VITE_SUPABASE_ANON_KEY: VALID_KEY })).toBe(
      VALID_URL,
    );
  });
});

describe('parseAuthProviders', () => {
  it('없거나 비면 기본값 google,kakao', () => {
    expect(parseAuthProviders(undefined)).toEqual(DEFAULT_AUTH_PROVIDERS);
    expect(parseAuthProviders('')).toEqual([AuthProvider.GOOGLE, AuthProvider.KAKAO]);
    expect(parseAuthProviders(' , ,')).toEqual([AuthProvider.GOOGLE, AuthProvider.KAKAO]);
  });

  it('대소문자·공백을 정리하고 중복을 제거하며 순서를 지킨다', () => {
    expect(parseAuthProviders(' Kakao , GITHUB,kakao,google ')).toEqual([
      AuthProvider.KAKAO,
      AuthProvider.GITHUB,
      AuthProvider.GOOGLE,
    ]);
  });

  it('알 수 없는 값은 무시하고, 모두 무시되면 기본값', () => {
    expect(parseAuthProviders('naver,github,line')).toEqual([AuthProvider.GITHUB]);
    expect(parseAuthProviders('naver,line')).toEqual([AuthProvider.GOOGLE, AuthProvider.KAKAO]);
  });

  it('apple을 허용한다 (모바일 앱 Sign in with Apple)', () => {
    expect(AuthProvider.APPLE).toBe('apple');
    expect(parseAuthProviders('Apple, google')).toEqual([AuthProvider.APPLE, AuthProvider.GOOGLE]);
  });

  it('기본값 배열을 외부에서 바꿔도 다음 결과에 영향이 없다', () => {
    const first = parseAuthProviders(undefined);

    first.push(AuthProvider.GITHUB);

    expect(parseAuthProviders(undefined)).toEqual([AuthProvider.GOOGLE, AuthProvider.KAKAO]);
  });
});

describe('parseCloudConfig — JWT 패딩 우회 방지', () => {
  /** base64url 부분에 = 패딩을 붙인 JWT */
  const createPaddedJwt = (payload: Record<string, unknown>): string => {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

    return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.c2lnbmF0dXJl`;
  };

  it('= 패딩이 붙은 service_role JWT도 SECRET_KEY 사유로 거부한다', () => {
    // payload 길이를 바꿔 가며 패딩이 1·2개 붙는 경우를 모두 확인한다
    for (const iss of ['su', 'sup']) {
      const key = createPaddedJwt({ role: 'service_role', iss });

      expect(key.split('.')[1]).toMatch(/=$/);
      expect(parseCloudConfig({ url: VALID_URL, anonKey: key })).toEqual({
        ok: false,
        issues: [CloudConfigIssue.SECRET_KEY],
      });
    }
  });

  it.each([
    ['= 3개', '==='],
    ['= 여러 개', '='.repeat(40)],
    ['%3D', '%3D'],
    ['%3d 여러 개', '%3d%3D%3d'],
    ['= 와 %3D 섞임', '=%3D='],
  ])('payload 끝에 패딩(%s)을 덧붙인 service_role JWT도 SECRET_KEY 사유로 거부한다', (_name, padding) => {
    const [header, payload, signature] = createJwt({ role: 'service_role', iss: 'dummy' }).split('.');
    const key = `${header}.${payload}${padding}.${signature}`;

    expect(parseCloudConfig({ url: VALID_URL, anonKey: key })).toEqual({
      ok: false,
      issues: [CloudConfigIssue.SECRET_KEY],
    });
  });

  it('header 끝에 패딩(=== · %3D)을 덧붙여도 JWT 모양으로 보고 SECRET_KEY로 거부한다', () => {
    const [header, payload, signature] = createJwt({ role: 'service_role', iss: 'dummy' }).split('.');

    for (const padding of ['===', '%3D']) {
      expect(
        parseCloudConfig({ url: VALID_URL, anonKey: `${header}${padding}.${payload}.${signature}` }),
      ).toEqual({
        ok: false,
        issues: [CloudConfigIssue.SECRET_KEY],
      });
    }
  });

  it('패딩을 많이 덧붙인 anon JWT는 허용하고, 아주 긴 = 열도 빠르게(선형으로) 판정한다', () => {
    const [header, payload, signature] = createJwt({ role: 'anon', iss: 'dummy' }).split('.');

    expect(parseCloudConfig({ url: VALID_URL, anonKey: `${header}.${payload}===.${signature}` }).ok).toBe(
      true,
    );
  });

  it('조각 끝에 아주 긴 패딩(=·%3D)이 붙어도 끝 패딩 제거가 선형으로 끝나고 판정이 맞다', () => {
    // 실측 시간은 CI에서 흔들리므로 재지 않는다 — 이차 시간이면 20만 자 입력에서 테스트 시간 제한을 넘는다
    const [header, payload, signature] = createJwt({ role: 'service_role', iss: 'dummy' }).split('.');
    const anonParts = createJwt({ role: 'anon', iss: 'dummy' }).split('.');
    const longEquals = '='.repeat(200_000);
    const longEncoded = '%3D'.repeat(70_000);
    const longMixed = '%3d='.repeat(50_000);

    // 가운데 조각이 패딩뿐이면 JWT가 아니다 (형식 오류)
    for (const padding of [longEquals, longEncoded, longMixed]) {
      expect(parseCloudConfig({ url: VALID_URL, anonKey: `x.${padding}.y` })).toEqual({
        ok: false,
        issues: [CloudConfigIssue.INVALID_ANON_KEY],
      });
    }

    // 앞 조각·가운데 조각 끝의 긴 패딩을 떼고 payload를 디코드한다
    expect(
      parseCloudConfig({
        url: VALID_URL,
        anonKey: `${header}${longEquals}.${payload}${longEncoded}.${signature}`,
      }),
    ).toEqual({ ok: false, issues: [CloudConfigIssue.SECRET_KEY] });
    expect(
      parseCloudConfig({
        url: VALID_URL,
        anonKey: `${anonParts[0]}${longMixed}.${anonParts[1]}${longEquals}.${anonParts[2]}`,
      }),
    ).toEqual({ ok: false, issues: [CloudConfigIssue.INVALID_ANON_KEY] });
  });

  it('= 패딩이 붙은 anon JWT는 허용한다', () => {
    const key = createPaddedJwt({ role: 'anon', iss: 's' });

    expect(key.split('.')[1]).toMatch(/=$/);
    expect(parseCloudConfig({ url: VALID_URL, anonKey: key }).ok).toBe(true);
  });
});

describe('공급자 라벨', () => {
  it('Apple 로그인 버튼 이름·문구·표식', () => {
    expect(PROVIDER_LABELS[AuthProvider.APPLE]).toBe('Apple');
    expect(PROVIDER_CONTINUE_LABELS[AuthProvider.APPLE]).toBe('Apple로 계속하기');
    expect(PROVIDER_MONOGRAMS[AuthProvider.APPLE]).toBe('A');
  });

  it('모든 공급자에 라벨이 있다', () => {
    for (const provider of Object.values(AuthProvider)) {
      expect(PROVIDER_LABELS[provider]).toBeTruthy();
      expect(PROVIDER_CONTINUE_LABELS[provider]).toBeTruthy();
      expect(PROVIDER_MONOGRAMS[provider]).toBeTruthy();
    }
  });
});
