import { describe, expect, it } from 'vitest';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { LoginDraft, LoginDraftStorage } from '@renderer/cloud/LoginDraft';
import {
  discardLoginDraft,
  LOGIN_DRAFT_MAX_AGE_MS,
  LOGIN_DRAFT_STORAGE_KEY,
  saveLoginDraft,
  takeLoginDraft,
} from '@renderer/cloud/LoginDraft';

const createStorage = (): LoginDraftStorage & { items: Record<string, string> } => {
  const items: Record<string, string> = {};

  return {
    items,
    getItem: (key) => items[key] ?? null,
    setItem: (key, value) => {
      items[key] = value;
    },
    removeItem: (key) => {
      delete items[key];
    },
  };
};

const NOW_MS = Date.parse('2026-12-14T09:00:00Z');

const PLAN: RoutePlan = {
  id: '0b0e1f0a-6a52-4f0e-9d0e-3c1a5f3f8a11',
  name: '',
  mountain: {
    id: 'seoraksan',
    name: '설악산',
    elevation: 1708,
    region: '강원',
    summit: { lng: 128.4655, lat: 38.1192 },
  },
  waypoints: [
    { lng: 128.4487, lat: 38.0865 },
    { lng: 128.4653, lat: 38.1192 },
  ],
  path: [
    { lng: 128.4487, lat: 38.0865, elevation: 459 },
    { lng: 128.457, lat: 38.104, elevation: 1023 },
    { lng: 128.4653, lat: 38.1192, elevation: 1701 },
  ],
  departure: '2026-12-20T07:00:00.000Z',
  memo: '스틱 챙기기',
  createdAt: '2026-12-14T08:59:00.000Z',
  updatedAt: '2026-12-14T08:59:00.000Z',
};

const DRAFT: LoginDraft = { plan: PLAN, featuredCourseId: null };

describe('saveLoginDraft · takeLoginDraft', () => {
  it('남긴 경로를 그대로 꺼내고, 꺼내면 지운다', () => {
    const storage = createStorage();

    expect(saveLoginDraft(storage, DRAFT, NOW_MS)).toBe(true);

    const taken = takeLoginDraft(storage, NOW_MS + 60_000);

    expect(taken?.plan.waypoints).toEqual(PLAN.waypoints);
    expect(taken?.plan.path).toEqual(PLAN.path);
    expect(taken?.plan.memo).toBe('스틱 챙기기');
    expect(taken?.featuredCourseId).toBeNull();
    expect(storage.items[LOGIN_DRAFT_STORAGE_KEY]).toBeUndefined();
    expect(takeLoginDraft(storage, NOW_MS + 60_000)).toBeNull();
  });

  it('인기 코스 id를 함께 남긴다', () => {
    const storage = createStorage();

    saveLoginDraft(storage, { plan: PLAN, featuredCourseId: 'seoraksan-daecheongbong' }, NOW_MS);

    expect(takeLoginDraft(storage, NOW_MS)?.featuredCourseId).toBe('seoraksan-daecheongbong');
  });

  it('유효 시간이 지났으면 버린다', () => {
    const storage = createStorage();

    saveLoginDraft(storage, DRAFT, NOW_MS);

    expect(takeLoginDraft(storage, NOW_MS + LOGIN_DRAFT_MAX_AGE_MS + 1)).toBeNull();
    expect(storage.items[LOGIN_DRAFT_STORAGE_KEY]).toBeUndefined();
  });

  it('저장 시각이 미래면 버린다', () => {
    const storage = createStorage();

    saveLoginDraft(storage, DRAFT, NOW_MS);

    expect(takeLoginDraft(storage, NOW_MS - 1)).toBeNull();
  });

  it.each([
    ['JSON이 아님', 'not json'],
    ['저장 시각 없음', JSON.stringify({ plan: PLAN, featuredCourseId: null })],
    ['계획 형식이 틀림', JSON.stringify({ plan: { ...PLAN, path: 'x' }, featuredCourseId: null, savedAt: NOW_MS })],
    ['경로 점이 하나', JSON.stringify({ plan: { ...PLAN, path: [PLAN.path[0]] }, featuredCourseId: null, savedAt: NOW_MS })],
    ['경유점이 하나', JSON.stringify({ plan: { ...PLAN, waypoints: [PLAN.waypoints[0]] }, featuredCourseId: null, savedAt: NOW_MS })],
    ['코스 id 형식이 틀림', JSON.stringify({ plan: PLAN, featuredCourseId: 3, savedAt: NOW_MS })],
  ])('형식이 틀린 보관본은 버린다: %s', (_label, raw) => {
    const storage = createStorage();

    storage.items[LOGIN_DRAFT_STORAGE_KEY] = raw;

    expect(takeLoginDraft(storage, NOW_MS)).toBeNull();
    expect(storage.items[LOGIN_DRAFT_STORAGE_KEY]).toBeUndefined();
  });

  it('저장소를 쓸 수 없으면 조용히 넘어간다', () => {
    const broken: LoginDraftStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };

    expect(saveLoginDraft(broken, DRAFT, NOW_MS)).toBe(false);
    expect(saveLoginDraft(null, DRAFT, NOW_MS)).toBe(false);
    expect(takeLoginDraft(broken, NOW_MS)).toBeNull();
    expect(takeLoginDraft(null, NOW_MS)).toBeNull();
    expect(() => discardLoginDraft(broken)).not.toThrow();
  });
});

describe('discardLoginDraft', () => {
  it('보관본을 지운다', () => {
    const storage = createStorage();

    saveLoginDraft(storage, DRAFT, NOW_MS);
    discardLoginDraft(storage);

    expect(takeLoginDraft(storage, NOW_MS)).toBeNull();
  });
});
