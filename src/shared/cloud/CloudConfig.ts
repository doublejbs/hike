import { isRecord } from '../util/TypeGuard';
import { AuthProvider } from './AuthProvider';
import { CloudConfigIssue } from './CloudConfigIssue';

/** 환경 변수 원문 (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_AUTH_PROVIDERS) */
export interface CloudConfigEnv {
  url?: string;
  anonKey?: string;
  providers?: string;
}

/** 검증을 통과한 서버 설정 */
export interface CloudConfig {
  /** Supabase origin (경로 없음, 끝 슬래시 없음) */
  origin: string;
  anonKey: string;
  providers: AuthProvider[];
}

export type CloudConfigResult = { ok: true; config: CloudConfig } | { ok: false; issues: CloudConfigIssue[] };

export const DEFAULT_AUTH_PROVIDERS: readonly AuthProvider[] = [AuthProvider.GOOGLE, AuthProvider.KAKAO];

const MAX_URL_LENGTH = 2048;
const ANON_KEY_PATTERN = /^\S{20,4096}$/;
/** 로컬 Supabase(supabase start)용으로 http를 허용하는 호스트 */
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost']);
const KNOWN_PROVIDERS = new Set<string>(Object.values(AuthProvider));
/** Supabase 비밀(서버 전용) 키 접두사 */
const SECRET_KEY_PREFIX = 'sb_secret_';
/** JWT 각 부분의 본문: base64url(표준 base64 문자도 허용). 패딩은 trimBase64Padding으로 먼저 뗀다 */
const JWT_PART_PATTERN = /^[A-Za-z0-9_\-+/]+$/;
/** base64url 글자 하나 (앞 조각 끝·뒤 조각 시작 확인 — 그 바깥에 다른 글자가 붙어도 된다) */
const BASE64_CHAR_PATTERN = /^[A-Za-z0-9_\-+/]$/;
const PADDING_CHAR = '=';
/** URL 인코딩된 패딩 (대소문자 무관 비교용 소문자) */
const ENCODED_PADDING = '%3d';
const ANON_ROLE = 'anon';

const isAuthProvider = (value: string): value is AuthProvider => KNOWN_PROVIDERS.has(value);

/** https, 또는 루프백 호스트의 http인지 (OAuth 인가 URL 판정과 공용) */
export const isAllowedServerProtocol = (url: URL): boolean =>
  url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTNAMES.has(url.hostname));

/** origin만 있는 서버 URL이면 origin을, 아니면 null (경로·쿼리·해시·사용자 정보 거부) */
const parseServerOrigin = (text: string): string | null => {
  if (text.length > MAX_URL_LENGTH || text.includes('?') || text.includes('#')) {
    return null;
  }

  let url: URL;

  try {
    url = new URL(text);
  } catch {
    return null;
  }

  if (!isAllowedServerProtocol(url)) {
    return null;
  }

  if (url.username !== '' || url.password !== '' || url.pathname !== '/') {
    return null;
  }

  return url.origin;
};

/**
 * 끝의 패딩(`=`·URL 인코딩된 `%3D`, 개수 제한 없음)을 뗀다. 패딩을 덧붙여 JWT 판정을 피하지 못하게 한다.
 * 정규식 대신 끝에서부터 한 번 훑으므로 입력 길이에 선형이다.
 */
const trimBase64Padding = (text: string): string => {
  let end = text.length;

  for (;;) {
    if (text.charAt(end - 1) === PADDING_CHAR) {
      end -= 1;
    } else if (
      end >= ENCODED_PADDING.length &&
      text.slice(end - ENCODED_PADDING.length, end).toLowerCase() === ENCODED_PADDING
    ) {
      end -= ENCODED_PADDING.length;
    } else {
      break;
    }
  }

  return text.slice(0, end);
};

/** base64url 문자열(패딩을 뗀)을 UTF-8 텍스트로 (전역 atob 사용). 해석할 수 없으면 null */
const decodeBase64Url = (text: string): string | null => {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');

  try {
    const binary = atob(padded);

    return new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(binary, (char) => char.charCodeAt(0)),
    );
  } catch {
    return null;
  }
};

/** payload 부분을 디코드한 JSON 객체, 아니면 null. 서명은 검증하지 않는다 */
const readJwtPayload = (payloadPart: string): Record<string, unknown> | null => {
  const json = decodeBase64Url(payloadPart);

  if (json === null) {
    return null;
  }

  try {
    const payload: unknown = JSON.parse(json);

    return isRecord(payload) ? payload : null;
  } catch {
    return null;
  }
};

/**
 * 값 안의 JWT 모양 부분 문자열(점으로 이어진 base64url 3부분)마다 payload 후보(패딩을 뗀)를 돌려준다.
 * 'Bearer '·따옴표·앞뒤 다른 글자가 붙어도 찾도록, 점으로 나눈 조각 중 가운데 조각이 패딩(`=`·`%3D`)을 떼면 온전한 base64url이고
 * 앞 조각이 (패딩을 떼면) base64url 글자로 끝나며 뒤 조각이 base64url 글자로 시작하면 후보로 본다.
 */
const findJwtPayloadParts = (value: string): string[] => {
  const pieces = value.split('.');
  const payloadParts: string[] = [];

  for (let index = 1; index < pieces.length - 1; index += 1) {
    const before = trimBase64Padding(pieces[index - 1] ?? '');
    const middle = trimBase64Padding(pieces[index] ?? '');
    const after = pieces[index + 1] ?? '';

    if (
      JWT_PART_PATTERN.test(middle) &&
      BASE64_CHAR_PATTERN.test(before.slice(-1)) &&
      BASE64_CHAR_PATTERN.test(after.charAt(0))
    ) {
      payloadParts.push(middle);
    }
  }

  return payloadParts;
};

/**
 * 클라이언트에 넣으면 안 되는 서버 전용 키가 값 안에 들어 있는지:
 * 값 어디에든 sb_secret_가 있거나, 값 안의 JWT 모양 부분 문자열 중 payload role이 anon이 아닌 것(service_role 등)이 있으면 true.
 * 형식이 어긋난 값('Bearer …', 따옴표, 앞뒤 글자)도 VITE_* 치환으로 번들에 남으므로 형식 검사보다 먼저 본다.
 * sb_publishable_ 키, 정상 anon JWT, JWT 모양이 아닌 문자열은 공개 키로 본다.
 */
const isSecretKey = (key: string): boolean => {
  if (key.includes(SECRET_KEY_PREFIX)) {
    return true;
  }

  return findJwtPayloadParts(key).some((part) => {
    const payload = readJwtPayload(part);

    return payload !== null && payload.role !== ANON_ROLE;
  });
};

/** 쉼표 구분 공급자 목록: 대소문자·공백 정리, 알 수 없는 값 무시, 중복 제거, 비면 기본값 */
export const parseAuthProviders = (text: string | undefined): AuthProvider[] => {
  const providers: AuthProvider[] = [];

  for (const token of (text ?? '').split(',')) {
    const name = token.trim().toLowerCase();

    if (isAuthProvider(name) && !providers.includes(name)) {
      providers.push(name);
    }
  }

  return providers.length > 0 ? providers : [...DEFAULT_AUTH_PROVIDERS];
};

/** 환경 값을 검증한다. 잘못되면 고칠 변수를 모두 담은 issues를 돌려준다 */
export const parseCloudConfig = (env: CloudConfigEnv): CloudConfigResult => {
  const issues: CloudConfigIssue[] = [];
  const urlText = env.url?.trim() ?? '';
  const anonKey = env.anonKey?.trim() ?? '';
  const origin = urlText === '' ? null : parseServerOrigin(urlText);

  if (urlText === '') {
    issues.push(CloudConfigIssue.MISSING_URL);
  } else if (origin === null) {
    issues.push(CloudConfigIssue.INVALID_URL);
  }

  if (anonKey === '') {
    issues.push(CloudConfigIssue.MISSING_ANON_KEY);
  } else if (isSecretKey(anonKey)) {
    // 형식 검사보다 먼저 본다 (형식이 어긋나도 비밀 키면 빌드를 막아야 한다). 키 값은 결과·오류·로그에 넣지 않는다
    issues.push(CloudConfigIssue.SECRET_KEY);
  } else if (!ANON_KEY_PATTERN.test(anonKey)) {
    issues.push(CloudConfigIssue.INVALID_ANON_KEY);
  }

  if (origin === null || issues.length > 0) {
    return { ok: false, issues };
  }

  return { ok: true, config: { origin, anonKey, providers: parseAuthProviders(env.providers) } };
};
