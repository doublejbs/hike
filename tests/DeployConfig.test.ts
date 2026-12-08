import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** 배포 설정 파일을 저장소 루트 기준으로 읽는다 */
const readRepoFile = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

interface VercelHeader {
  key: string;
  value: string;
}

interface VercelHeaderRule {
  source: string;
  headers: VercelHeader[];
}

interface VercelConfig {
  headers?: VercelHeaderRule[];
  rewrites?: unknown;
}

const SECURITY_HEADERS = [
  'X-Content-Type-Options',
  'Referrer-Policy',
  'X-Frame-Options',
  'Strict-Transport-Security',
];

const findHeaderValue = (config: VercelConfig, source: string, key: string): string | undefined =>
  config.headers
    ?.find((rule) => rule.source === source)
    ?.headers.find((header) => header.key.toLowerCase() === key.toLowerCase())?.value;

/**
 * yml 최상위 키 블록의 줄 (주석·빈 줄 제외, 앞뒤 공백 제거). 파서 의존성 없이 필요한 줄만 본다.
 * 블록은 `key:` 다음 줄부터 들여쓰지 않은 다음 줄 전까지다.
 */
const readTopLevelBlock = (yml: string, key: string): string[] => {
  const lines = yml.split('\n');
  const start = lines.findIndex((line) => line === `${key}:`);

  if (start < 0) {
    return [];
  }

  const block: string[] = [];

  for (const line of lines.slice(start + 1)) {
    const trimmed = line.trim();

    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }

    if (!/^\s/.test(line)) {
      break;
    }

    block.push(trimmed);
  }

  return block;
};

/** `- '값'`·`- 값` 목록 항목의 값 */
const toListValue = (line: string): string => line.replace(/^-\s*/, '').replace(/^['"]|['"]$/g, '');

describe('웹 배포 설정 (src/web/public/vercel.json)', () => {
  const config = JSON.parse(readRepoFile('src/web/public/vercel.json')) as VercelConfig;

  it.each(SECURITY_HEADERS)('모든 경로에 보안 헤더 %s를 붙인다', (key) => {
    expect(findHeaderValue(config, '/(.*)', key)).toBeTruthy();
  });

  it('보안 헤더 값이 바뀌지 않았다', () => {
    expect(findHeaderValue(config, '/(.*)', 'X-Content-Type-Options')).toBe('nosniff');
    expect(findHeaderValue(config, '/(.*)', 'X-Frame-Options')).toBe('DENY');
  });

  it('해시가 붙은 /assets/ 는 1년 immutable 캐시', () => {
    const cacheControl = findHeaderValue(config, '/assets/(.*)', 'Cache-Control') ?? '';

    expect(cacheControl).toContain('max-age=31536000');
    expect(cacheControl).toContain('immutable');
  });

  it.each(['/', '/index.html', '/about/', '/about/index.html'])('%s 는 no-cache (새 배포를 바로 받는다)', (source) => {
    expect(findHeaderValue(config, source, 'Cache-Control')).toBe('no-cache');
  });

  it('CSP 헤더는 두지 않는다 (CSP는 빌드가 meta 태그로 넣는다)', () => {
    const keys = (config.headers ?? []).flatMap((rule) =>
      rule.headers.map((header) => header.key.toLowerCase()),
    );

    expect(keys).not.toContain('content-security-policy');
  });

  it('rewrites는 두지 않는다', () => {
    expect(config.rewrites).toBeUndefined();
  });
});

describe('데스크탑 패키징 설정 (electron-builder.yml)', () => {
  const yml = readRepoFile('electron-builder.yml');

  it('files의 포함 항목에 .env·src·node_modules가 없고, node_modules·.env는 명시적으로 제외한다', () => {
    const entries = readTopLevelBlock(yml, 'files').map(toListValue);
    const included = entries.filter((entry) => !entry.startsWith('!'));
    const excluded = entries.filter((entry) => entry.startsWith('!'));

    expect(included.length).toBeGreaterThan(0);

    for (const entry of included) {
      expect(entry).not.toMatch(/(^|\/)\.env/);
      expect(entry).not.toMatch(/^(\.\/)?src(\/|$)/);
      expect(entry).not.toContain('node_modules');
      expect(entry).not.toBe('**/*');
    }

    expect(excluded).toEqual(expect.arrayContaining(['!node_modules/**/*', '!**/.env', '!**/.env.*']));
  });

  it('mac target은 dmg이며 arm64·x64 두 아키텍처다', () => {
    const mac = readTopLevelBlock(yml, 'mac');
    const targetIndex = mac.indexOf('target:');

    expect(targetIndex).toBeGreaterThanOrEqual(0);

    const targetLines = mac.slice(targetIndex + 1);

    expect(targetLines).toContain('- target: dmg');
    expect(targetLines).toContain('- arm64');
    expect(targetLines).toContain('- x64');
    expect(targetLines.filter((line) => line.startsWith('- target:'))).toEqual(['- target: dmg']);
  });
});
