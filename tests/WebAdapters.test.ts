import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_GPX_BYTES, buildGpxFileName, sanitizeGpxFileName } from '@shared/domain/gpx/GpxFileRules';
import {
  buildContentSecurityPolicy,
  buildMobileContentSecurityPolicy,
  buildWebContentSecurityPolicy,
} from '@shared/security/ContentSecurityPolicy';
import { validateHttpsUrl } from '@shared/validation/InputValidator';
import { createCacheRecord, isCacheRecord, isCacheRecordExpired, toCacheStoreKey } from '@web/CacheRecord';
import { openExternalLink } from '@web/ExternalLinkAdapter';
import type { GpxFileSource } from '@web/GpxFileAdapter';
import { importGpxFromPicker, readGpxFile } from '@web/GpxFileAdapter';
import { MemoryCache } from '@web/MemoryCache';

const NOW = Date.parse('2026-12-03T00:00:00Z');
const HOUR_MS = 60 * 60 * 1000;
const GPX_XML = '<?xml version="1.0"?><gpx version="1.1"></gpx>';

const isNumber = (value: unknown): value is number => typeof value === 'number';

const createFile = (
  name: string,
  size: number,
  text: () => Promise<string> = async () => GPX_XML,
): GpxFileSource => ({
  name,
  size,
  text,
});

describe('CacheRecord (IndexedDB·메모리 캐시 레코드)', () => {
  it('스토어 키는 버전 접두사 + 서비스 키', () => {
    expect(toCacheStoreKey('weather:37.66,126.98,800')).toBe('v1:weather:37.66,126.98,800');
    expect(createCacheRecord('overpass:1', 1, HOUR_MS, NOW).key).toBe('v1:overpass:1');
  });

  it('레코드는 저장 시각과 만료 시각(저장 + maxAge)을 담는다', () => {
    const record = createCacheRecord('k', { a: 1 }, HOUR_MS, NOW);

    expect(record).toEqual({ key: 'v1:k', savedAt: NOW, expiresAt: NOW + HOUR_MS, value: { a: 1 } });
    expect(isCacheRecord(record)).toBe(true);
    expect(isCacheRecord({ key: 'v1:k', savedAt: 'x', expiresAt: 1, value: 1 })).toBe(false);
    expect(isCacheRecord({ key: 'v1:k', savedAt: 1, expiresAt: 1 })).toBe(false);
    expect(isCacheRecord(null)).toBe(false);
  });

  it('정리 대상 판정은 쓸 때 정한 만료 시각 기준', () => {
    const record = createCacheRecord('k', 1, HOUR_MS, NOW);

    expect(isCacheRecordExpired(record, NOW + HOUR_MS)).toBe(false);
    expect(isCacheRecordExpired(record, NOW + HOUR_MS + 1)).toBe(true);
  });
});

describe('MemoryCache (IndexedDB 불가 시 폴백)', () => {
  it('만료·타입 가드를 적용하고 복사본을 돌려준다', async () => {
    let now = NOW;
    const cache = new MemoryCache(() => now);
    const value = { count: 1 };

    await cache.write('k', value, HOUR_MS);
    value.count = 2;

    const read = await cache.read(
      'k',
      HOUR_MS,
      (item): item is { count: number } => typeof item === 'object',
    );

    expect(read).toEqual({ count: 1 });
    expect(await cache.read('k', HOUR_MS, isNumber)).toBeNull();

    now += HOUR_MS + 1;
    expect(await cache.read('k', HOUR_MS, (item): item is unknown => item !== undefined)).toBeNull();
  });

  it('미래 시각에 저장된 항목은 미스 (데스크탑 디스크 캐시와 같은 판정)', async () => {
    let now = NOW;
    const cache = new MemoryCache(() => now);

    await cache.write('k', 1, HOUR_MS);
    now -= 1;
    expect(await cache.read('k', HOUR_MS, isNumber)).toBeNull();
  });

  it('항목 수 상한(200)을 넘으면 가장 오래된 항목부터 버린다', async () => {
    const cache = new MemoryCache(() => NOW);

    for (let index = 0; index <= 200; index += 1) {
      await cache.write(`k${index}`, index, HOUR_MS);
    }

    expect(await cache.read('k0', HOUR_MS, isNumber)).toBeNull();
    expect(await cache.read('k1', HOUR_MS, isNumber)).toBe(1);
    expect(await cache.read('k200', HOUR_MS, isNumber)).toBe(200);
  });
});

describe('GPX 가져오기·내보내기 규칙 (데스크탑과 공용)', () => {
  it('.gpx 파일을 읽는다 (확장자 대소문자 무관)', async () => {
    expect(await readGpxFile(createFile('route.gpx', 100))).toBe(GPX_XML);
    expect(await readGpxFile(createFile('ROUTE.GPX', 100))).toBe(GPX_XML);
  });

  it('20 MB를 넘으면 내용을 읽기 전에 거부한다', async () => {
    let isRead = false;
    const file = createFile('big.gpx', MAX_GPX_BYTES + 1, async () => {
      isRead = true;

      return GPX_XML;
    });

    await expect(readGpxFile(file)).rejects.toThrow('GPX 파일이 너무 큽니다. (최대 20 MB)');
    expect(isRead).toBe(false);
    expect(await readGpxFile(createFile('edge.gpx', MAX_GPX_BYTES))).toBe(GPX_XML);
  });

  it('.gpx가 아니면 거부하고, 읽기 실패는 한글 메시지', async () => {
    await expect(readGpxFile(createFile('route.kml', 10))).rejects.toThrow(
      'GPX(.gpx) 파일만 가져올 수 있습니다.',
    );
    await expect(
      readGpxFile(
        createFile('route.gpx', 10, async () => {
          throw new Error('NotReadableError');
        }),
      ),
    ).rejects.toThrow('GPX 파일을 읽지 못했습니다.');
  });

  it('내보낼 파일 이름에서 경로·제어 문자를 없앤다', () => {
    expect(buildGpxFileName('북한산/백운대: 1일차')).toBe('북한산_백운대_ 1일차.gpx');
    expect(buildGpxFileName('...')).toBe('route.gpx');
    expect(sanitizeGpxFileName('a'.repeat(200))).toHaveLength(80);
  });
});

describe('외부 링크 허용 판정 (데스크탑·웹 공용 validateHttpsUrl)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('https만 허용하고 정규화된 URL을 돌려준다', () => {
    expect(validateHttpsUrl('https://commons.wikimedia.org/wiki/File:A.jpg')).toBe(
      'https://commons.wikimedia.org/wiki/File:A.jpg',
    );
  });

  it('http·javascript·data·잘못된 URL·너무 긴 URL·문자열 아닌 값은 거부한다', () => {
    expect(() => validateHttpsUrl('http://example.com')).toThrow('https 링크만 열 수 있습니다.');
    expect(() => validateHttpsUrl('javascript:alert(1)')).toThrow('https 링크만 열 수 있습니다.');
    expect(() => validateHttpsUrl('data:text/html,hi')).toThrow();
    expect(() => validateHttpsUrl('not a url')).toThrow('열 수 없는 링크입니다.');
    expect(() => validateHttpsUrl(`https://example.com/${'a'.repeat(2100)}`)).toThrow();
    expect(() => validateHttpsUrl(42)).toThrow();
  });

  it('사용자 정보(아이디·비밀번호)가 든 URL은 거부한다 (호스트 위장 방지)', () => {
    const message = '사용자 정보가 포함된 링크는 열 수 없습니다.';

    expect(() => validateHttpsUrl('https://accounts.google.com@evil.example/')).toThrow(message);
    expect(() => validateHttpsUrl('https://user:pass@example.com/')).toThrow(message);
    expect(() => validateHttpsUrl('https://:pass@example.com/')).toThrow(message);
  });

  it('새 탭은 검증한 URL로 opener·referrer 없이 연다', () => {
    const open = vi.fn();

    vi.stubGlobal('window', { open });
    openExternalLink('https://commons.wikimedia.org/wiki/File:A B.jpg');

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(
      'https://commons.wikimedia.org/wiki/File:A%20B.jpg',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('허용되지 않은 URL은 창을 열지 않고 던진다', () => {
    const open = vi.fn();

    vi.stubGlobal('window', { open });
    expect(() => openExternalLink('https://a@evil.example/')).toThrow();
    expect(() => openExternalLink('http://example.com')).toThrow();
    expect(open).not.toHaveBeenCalled();
  });
});

/** GPX 파일 선택 테스트용 가짜 DOM (input·document·window 중 쓰는 부분만) */
const createFakeDom = () => {
  const windowListeners = new Map<string, Set<() => void>>();
  const inputListeners = new Map<string, Set<() => void>>();
  const input = {
    type: '',
    accept: '',
    hidden: false,
    files: [] as Array<{ name: string; size: number; text: () => Promise<string> }>,
    isAttached: false,
    addEventListener: (type: string, listener: () => void) => {
      const set = inputListeners.get(type) ?? new Set();

      set.add(listener);
      inputListeners.set(type, set);
    },
    removeEventListener: (type: string, listener: () => void) => {
      inputListeners.get(type)?.delete(listener);
    },
    remove: () => {
      input.isAttached = false;
    },
    click: () => {},
  };
  const emit = (listeners: Map<string, Set<() => void>>, type: string) => {
    for (const listener of [...(listeners.get(type) ?? [])]) {
      listener();
    }
  };

  vi.stubGlobal('document', {
    createElement: () => input,
    body: {
      append: () => {
        input.isAttached = true;
      },
    },
  });
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: () => void) => {
      const set = windowListeners.get(type) ?? new Set();

      set.add(listener);
      windowListeners.set(type, set);
    },
    removeEventListener: (type: string, listener: () => void) => {
      windowListeners.get(type)?.delete(listener);
    },
  });

  return {
    input,
    emitWindow: (type: string) => emit(windowListeners, type),
    emitInput: (type: string) => emit(inputListeners, type),
    countWindowListeners: () => [...windowListeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
};

describe('GPX 파일 선택 (cancel 이벤트 미지원 브라우저 폴백)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('창 포커스가 돌아온 뒤 잠시 기다려도 파일이 없으면 취소로 보고 input을 지운다', async () => {
    const dom = createFakeDom();
    const picked = importGpxFromPicker();

    expect(dom.input.isAttached).toBe(true);
    dom.emitWindow('focus');
    await vi.advanceTimersByTimeAsync(1_000);

    expect(await picked).toBeNull();
    expect(dom.input.isAttached).toBe(false);
    expect(dom.countWindowListeners()).toBe(0);
  });

  it('포커스 뒤 파일이 골라져 있으면 change를 기다려 읽는다', async () => {
    const dom = createFakeDom();
    const picked = importGpxFromPicker();

    dom.input.files = [{ name: 'route.gpx', size: 10, text: async () => GPX_XML }];
    dom.emitWindow('focus');
    await vi.advanceTimersByTimeAsync(1_000);
    dom.emitInput('change');

    expect(await picked).toBe(GPX_XML);
    expect(dom.input.isAttached).toBe(false);
  });

  it('cancel 이벤트가 오면 바로 null, 이후 포커스 타이머가 다시 끝내지 않는다', async () => {
    const dom = createFakeDom();
    const picked = importGpxFromPicker();

    dom.emitInput('cancel');
    expect(await picked).toBeNull();
    expect(dom.input.isAttached).toBe(false);
    expect(dom.countWindowListeners()).toBe(0);
  });
});

describe('CSP', () => {
  const readDirective = (policy: string, name: string): string[] =>
    policy
      .split('; ')
      .find((directive) => directive.startsWith(`${name} `))
      ?.split(' ')
      .slice(1) ?? [];
  const TILE_CONNECT_SOURCES = [
    "'self'",
    'https://server.arcgisonline.com',
    'https://s3.amazonaws.com/elevation-tiles-prod/',
    'https://demotiles.maplibre.org',
    'https://tiles.openfreemap.org',
  ];

  it('웹 connect-src는 타일·지도 자산 + 실제 호출하는 데이터 API 호스트 + 포트원 결제 서버(F14)만 (CORS 미확인 미러 제외)', () => {
    const web = buildWebContentSecurityPolicy();

    expect(new Set(readDirective(web, 'connect-src'))).toEqual(
      new Set([
        ...TILE_CONNECT_SOURCES,
        'https://overpass-api.de',
        'https://maps.mail.ru',
        'https://api.open-meteo.com',
        'https://nominatim.openstreetmap.org',
        'https://commons.wikimedia.org',
        'https://checkout-service.prod.iamport.co',
      ]),
    );
    expect(readDirective(web, 'connect-src')).toHaveLength(11);
  });

  it('데스크탑 connect-src에는 데이터 API가 없다 (main 프로세스가 호출)', () => {
    const desktop = buildContentSecurityPolicy();

    expect(readDirective(desktop, 'connect-src')).toEqual(TILE_CONNECT_SOURCES);
  });

  it('img-src는 위성 타일·사진 썸네일만 (DEM·일반 지도 벡터 타일은 fetch로 받으므로 넣지 않는다)', () => {
    for (const policy of [buildContentSecurityPolicy(), buildWebContentSecurityPolicy()]) {
      expect(readDirective(policy, 'img-src')).toEqual([
        "'self'",
        'data:',
        'blob:',
        'https://server.arcgisonline.com',
        'https://upload.wikimedia.org',
        'https://thumb.wikimedia.org',
      ]);
    }
  });

  it('production은 인라인 <style>을 막고 style 속성만 허용, dev는 HMR용으로 인라인 허용', () => {
    for (const policy of [buildContentSecurityPolicy(), buildWebContentSecurityPolicy()]) {
      expect(readDirective(policy, 'style-src')).toEqual(["'self'"]);
      expect(readDirective(policy, 'style-src-attr')).toEqual(["'unsafe-inline'"]);
    }

    // 웹은 포트원 결제 SDK 스크립트 origin 하나만 더한다 (F14)
    expect(readDirective(buildContentSecurityPolicy(), 'script-src')).toEqual(["'self'"]);
    expect(readDirective(buildWebContentSecurityPolicy(), 'script-src')).toEqual([
      "'self'",
      'https://cdn.portone.io',
    ]);

    const dev = buildContentSecurityPolicy(['https://localhost:5173', 'wss://localhost:5173']);

    expect(readDirective(dev, 'style-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(readDirective(dev, 'script-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(readDirective(dev, 'connect-src')).toContain('wss://localhost:5173');
  });

  it('웹 전용 지시문: object-src·base-uri·form-action', () => {
    const web = buildWebContentSecurityPolicy();
    const desktop = buildContentSecurityPolicy();

    expect(readDirective(web, 'object-src')).toEqual(["'none'"]);
    expect(readDirective(web, 'base-uri')).toEqual(["'self'"]);
    expect(readDirective(web, 'form-action')).toEqual(["'none'"]);
    expect(desktop).not.toContain('object-src');
    // meta로 전달할 수 없는 지시문은 넣지 않는다 (정적 호스팅 응답 헤더로 설정)
    expect(web).not.toContain('frame-ancestors');
  });

  it('웹 정책 문자열 전체 (결제 출처는 포트원 SDK·결제 서버만)', () => {
    expect(buildWebContentSecurityPolicy()).toBe(
      "default-src 'self'; script-src 'self' https://cdn.portone.io; style-src 'self'; " +
        "style-src-attr 'unsafe-inline'; img-src 'self' data: blob: https://server.arcgisonline.com " +
        "https://upload.wikimedia.org https://thumb.wikimedia.org; connect-src 'self' " +
        'https://server.arcgisonline.com https://s3.amazonaws.com/elevation-tiles-prod/ ' +
        'https://demotiles.maplibre.org https://tiles.openfreemap.org https://overpass-api.de ' +
        'https://maps.mail.ru https://api.open-meteo.com https://nominatim.openstreetmap.org ' +
        "https://commons.wikimedia.org https://checkout-service.prod.iamport.co; worker-src 'self' blob:; " +
        "child-src blob:; frame-src https://checkout-service.prod.iamport.co; font-src 'self' data:; " +
        "object-src 'none'; base-uri 'self'; form-action 'none'",
    );
  });

  it('모바일 정책은 웹 정책에서 포트원 결제를 빼고 공개 웹 origin(등산로 타일)을 connect-src에 더한 것', () => {
    const cloudOrigin = 'https://proj.supabase.co';
    const web = buildWebContentSecurityPolicy(cloudOrigin);
    const mobile = buildMobileContentSecurityPolicy(cloudOrigin, 'https://ridgeline.example');
    const withoutPayments = (sources: string[]) => sources.filter((source) => !source.includes('iamport'));

    expect(mobile).not.toContain('portone');
    expect(mobile).not.toContain('iamport');
    expect(mobile).not.toContain('frame-src');
    expect(readDirective(mobile, 'script-src')).toEqual(["'self'"]);
    expect(readDirective(mobile, 'connect-src')).toEqual([
      ...withoutPayments(readDirective(web, 'connect-src')),
      'https://ridgeline.example',
    ]);
    expect(readDirective(mobile, 'connect-src')).toContain(cloudOrigin);

    for (const name of ['default-src', 'img-src', 'worker-src', 'child-src', 'font-src', 'object-src']) {
      expect(readDirective(mobile, name)).toEqual(readDirective(web, name));
    }
  });

  it('모바일 정책은 origin 형식(https, 경로 없음)이 아닌 공개 웹 주소를 넣지 않는다', () => {
    const mobile = buildMobileContentSecurityPolicy();

    expect(mobile).not.toContain('iamport');
    expect(buildMobileContentSecurityPolicy(undefined, '')).toBe(mobile);
    expect(buildMobileContentSecurityPolicy(undefined, 'https://ridgeline.example/app')).toBe(mobile);
    expect(buildMobileContentSecurityPolicy(undefined, 'http://ridgeline.example')).toBe(mobile);
    expect(buildMobileContentSecurityPolicy(undefined, "https://a.test; script-src 'unsafe-inline'")).toBe(
      mobile,
    );
  });

  it('코드의 모든 s3 URL이 CSP의 DEM 경로 안에 있다', () => {
    const collectFiles = (directory: string): string[] =>
      readdirSync(directory).flatMap((name) => {
        const path = join(directory, name);

        return statSync(path).isDirectory() ? collectFiles(path) : [path];
      });
    const urls = collectFiles('src')
      .filter((path) => /\.(ts|tsx)$/.test(path) && !path.includes('ContentSecurityPolicy'))
      .flatMap((path) => readFileSync(path, 'utf-8').match(/https:\/\/s3\.amazonaws\.com[^'"`\s]*/g) ?? []);

    expect(urls.length).toBeGreaterThan(0);

    for (const url of urls) {
      expect(url.startsWith('https://s3.amazonaws.com/elevation-tiles-prod/')).toBe(true);
    }
  });
});
