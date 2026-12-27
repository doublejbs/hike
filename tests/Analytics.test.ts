import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { isAutomatedBrowser } from '@renderer/analytics/AnalyticsAutomation';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import type { IdStorage } from '@renderer/analytics/AnalyticsIdentity';
import { readOrCreateId } from '@renderer/analytics/AnalyticsIdentity';
import { INTERNAL_STORAGE_KEY, resolveInternalDevice } from '@renderer/analytics/AnalyticsInternal';
import { AnalyticsLayout } from '@renderer/analytics/AnalyticsLayout';
import { AnalyticsPlatform } from '@renderer/analytics/AnalyticsPlatform';
import { sanitizeAnalyticsProps } from '@renderer/analytics/AnalyticsProps';
import { readReferrerHost } from '@renderer/analytics/AnalyticsReferrer';
import type { AnalyticsTrackerDependencies } from '@renderer/analytics/AnalyticsTracker';
import { createAnalyticsTracker } from '@renderer/analytics/AnalyticsTracker';
import { buildAboutViewRequest } from '@web/landing/AboutAnalytics';

const STORED_ID = '11111111-2222-4333-8444-555555555555';
const NEW_ID = '99999999-8888-4777-8666-555555555555';

const createStorage = (items: Record<string, string> = {}): IdStorage & { items: Record<string, string> } => ({
  items,
  getItem: (key) => items[key] ?? null,
  setItem: (key, value) => {
    items[key] = value;
  },
});

describe('readOrCreateId', () => {
  it('저장된 uuid를 다시 쓴다', () => {
    expect(readOrCreateId(createStorage({ k: STORED_ID }), 'k', () => NEW_ID)).toBe(STORED_ID);
  });

  it('없거나 형식이 다르면 새로 만들어 남긴다', () => {
    const storage = createStorage({ k: 'not-uuid' });

    expect(readOrCreateId(storage, 'k', () => NEW_ID)).toBe(NEW_ID);
    expect(storage.items.k).toBe(NEW_ID);
  });

  it('저장소가 없거나 실패해도 새 값을 돌려준다', () => {
    const broken: IdStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };

    expect(readOrCreateId(null, 'k', () => NEW_ID)).toBe(NEW_ID);
    expect(readOrCreateId(broken, 'k', () => NEW_ID)).toBe(NEW_ID);
  });
});

describe('sanitizeAnalyticsProps', () => {
  it('문자열·숫자·불리언만 남기고 긴 문자열은 자른다', () => {
    expect(
      sanitizeAnalyticsProps({
        ref: 'threads',
        count: 3,
        ok: true,
        long: 'a'.repeat(150),
        nan: Number.NaN,
        obj: { a: 1 },
        'bad key': 'x',
        nil: null,
      }),
    ).toEqual({ ref: 'threads', count: 3, ok: true, long: 'a'.repeat(100) });
  });

  it('최대 10개', () => {
    const props = Object.fromEntries(Array.from({ length: 15 }, (_, index) => [`k${index}`, index]));

    expect(Object.keys(sanitizeAnalyticsProps(props))).toHaveLength(10);
  });

  it('없으면 빈 객체', () => {
    expect(sanitizeAnalyticsProps(undefined)).toEqual({});
  });
});

const createDeps = (overrides: Partial<AnalyticsTrackerDependencies> = {}): AnalyticsTrackerDependencies => ({
  isEnabled: true,
  platform: AnalyticsPlatform.WEB,
  getVisitorId: () => STORED_ID,
  getSessionId: () => NEW_ID,
  getLayout: () => AnalyticsLayout.COMPACT,
  send: vi.fn(async () => undefined),
  ...overrides,
});

describe('createAnalyticsTracker', () => {
  it('rpc 인자 모양으로 보낸다', () => {
    const deps = createDeps();

    createAnalyticsTracker(deps)(AnalyticsEvent.COURSE_OPEN, { courseId: 'bukhansan-baegundae' });

    expect(deps.send).toHaveBeenCalledWith({
      p_name: 'COURSE_OPEN',
      p_visitor_id: STORED_ID,
      p_session_id: NEW_ID,
      p_platform: 'WEB',
      p_layout: 'COMPACT',
      p_props: { courseId: 'bukhansan-baegundae' },
    });
  });

  it('꺼져 있으면 보내지 않는다', () => {
    const deps = createDeps({ isEnabled: false });

    createAnalyticsTracker(deps)(AnalyticsEvent.APP_OPEN);

    expect(deps.send).not.toHaveBeenCalled();
  });

  it('보내기 실패·식별 번호 실패는 던지지 않는다', () => {
    const rejecting = createDeps({ send: vi.fn(async () => Promise.reject(new Error('offline'))) });
    const throwing = createDeps({
      getVisitorId: () => {
        throw new Error('storage');
      },
    });

    expect(() => createAnalyticsTracker(rejecting)(AnalyticsEvent.APP_OPEN)).not.toThrow();
    expect(() => createAnalyticsTracker(throwing)(AnalyticsEvent.APP_OPEN)).not.toThrow();
  });
});

describe('buildAboutViewRequest', () => {
  it('anon 키로 REST rpc에 ABOUT_VIEW를 보낸다', () => {
    const { url, init } = buildAboutViewRequest(
      'https://demo.supabase.co',
      'anon-key',
      { visitorId: STORED_ID, sessionId: NEW_ID },
      '?ref=Threads',
      'search.naver.com',
    );

    expect(url).toBe('https://demo.supabase.co/rest/v1/rpc/ridgeline_track_event');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      p_name: 'ABOUT_VIEW',
      p_visitor_id: STORED_ID,
      p_session_id: NEW_ID,
      p_platform: 'ABOUT',
      p_layout: null,
      p_props: { ref: 'threads', referrer: 'search.naver.com' },
    });
  });
});

describe('0006_AppEvents.sql', () => {
  const sql = readFileSync(resolve('supabase/migrations/0006_AppEvents.sql'), 'utf8');

  it('표는 RLS를 켜고 정책 없이 anon·authenticated 권한을 거둔다', () => {
    expect(sql).toContain('alter table public.app_events enable row level security');
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).toContain('revoke all on table public.app_events from public, anon, authenticated');
  });

  it('기록 함수는 security definer·빈 search_path·auth.uid()로 user_id를 채운다', () => {
    expect(sql).toMatch(/security definer\s+set search_path = ''/);
    expect(sql).toContain('auth.uid()');
    expect(sql).toContain(
      'grant execute on function public.ridgeline_track_event(text, uuid, uuid, text, text, jsonb) to anon, authenticated, service_role',
    );
  });

  it('보관 365일 작업을 등록한다', () => {
    expect(sql).toContain("'ridgeline-app-events-retention'");
    expect(sql).toContain("interval '365 days'");
  });

  it('이벤트 이름이 서버 형식에 맞는다', () => {
    for (const name of Object.values(AnalyticsEvent)) {
      expect(name).toMatch(/^[A-Z][A-Z_]{1,39}$/);
    }
  });
});

describe('resolveInternalDevice', () => {
  it('표시가 없으면 내부 기기가 아니다', () => {
    expect(resolveInternalDevice(createStorage(), '')).toBe(false);
    expect(resolveInternalDevice(createStorage(), '?ref=naverblog')).toBe(false);
  });

  it('?internal=1이면 표시를 남기고 다음 방문에도 유지한다', () => {
    const storage = createStorage();

    expect(resolveInternalDevice(storage, '?internal=1')).toBe(true);
    expect(storage.items[INTERNAL_STORAGE_KEY]).toBe('1');
    expect(resolveInternalDevice(storage, '')).toBe(true);
  });

  it('?internal=0이면 표시를 지운다', () => {
    const storage = createStorage({ [INTERNAL_STORAGE_KEY]: '1' });

    expect(resolveInternalDevice(storage, '?internal=0')).toBe(false);
    expect(resolveInternalDevice(storage, '')).toBe(false);
  });

  it('다른 값은 무시하고 남은 표시를 따른다', () => {
    expect(resolveInternalDevice(createStorage({ [INTERNAL_STORAGE_KEY]: '1' }), '?internal=yes')).toBe(true);
    expect(resolveInternalDevice(createStorage(), '?internal=true')).toBe(false);
  });

  it('저장소가 없거나 실패하면 이번 주소의 인자만 본다', () => {
    const broken: IdStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };

    expect(resolveInternalDevice(null, '?internal=1')).toBe(true);
    expect(resolveInternalDevice(null, '')).toBe(false);
    expect(resolveInternalDevice(broken, '?internal=1')).toBe(true);
    expect(resolveInternalDevice(broken, '')).toBe(false);
  });
});

describe('isAutomatedBrowser', () => {
  it('일반 브라우저는 자동화가 아니다', () => {
    expect(isAutomatedBrowser({ webdriver: false, userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' })).toBe(false);
    expect(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148' })).toBe(false);
    expect(isAutomatedBrowser(null)).toBe(false);
  });

  it('webdriver 신호가 있으면 자동화다', () => {
    expect(isAutomatedBrowser({ webdriver: true, userAgent: 'Mozilla/5.0 Chrome/131.0' })).toBe(true);
  });

  it('User-Agent가 헤드리스·크롤러면 자동화다', () => {
    expect(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 HeadlessChrome/131.0' })).toBe(true);
    expect(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' })).toBe(true);
    expect(isAutomatedBrowser({ userAgent: 'vercel-screenshot/1.0' })).toBe(true);
  });
});

describe('readReferrerHost', () => {
  const OWN_HOST = 'trail-studio.vercel.app';

  it('도메인만 남기고 경로·검색어는 버린다', () => {
    expect(readReferrerHost('https://search.naver.com/search.naver?query=secret', OWN_HOST)).toBe('search.naver.com');
    expect(readReferrerHost('https://user:pw@Example.com:8443/path#hash', OWN_HOST)).toBe('example.com');
  });

  it('안드로이드 앱이 넘긴 주소는 패키지 이름을 남긴다', () => {
    expect(readReferrerHost('android-app://com.google.android.gm/', OWN_HOST)).toBe('com.google.android.gm');
  });

  it('직전 사이트가 없거나 우리 사이트면 빈 문자열', () => {
    expect(readReferrerHost('', OWN_HOST)).toBe('');
    expect(readReferrerHost('https://trail-studio.vercel.app/about/', OWN_HOST)).toBe('');
  });

  it('읽을 수 없거나 다른 형식의 주소는 버린다', () => {
    expect(readReferrerHost('not a url', OWN_HOST)).toBe('');
    expect(readReferrerHost('file:///Users/someone/a.html', OWN_HOST)).toBe('');
    expect(readReferrerHost('data:text/html,hi', OWN_HOST)).toBe('');
  });

  it('아주 긴 도메인은 100자로 자른다', () => {
    expect(readReferrerHost(`https://${'a'.repeat(60)}.${'b'.repeat(60)}.com/`, OWN_HOST)).toHaveLength(100);
  });
});
