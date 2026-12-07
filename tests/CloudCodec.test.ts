import { describe, expect, it } from 'vitest';
import { decodeMountain, encodeMountain, isTransientMountainId } from '@shared/cloud/MountainCodec';
import { toEastWestTrailMountainId } from '@shared/domain/eastwesttrail/EastWestTrail';
import { SETTINGS_VERSION, decodeSettings, encodeSettings } from '@shared/cloud/SettingsCodec';
import type { UserSettings } from '@shared/cloud/SettingsCodec';
import type { Mountain } from '@shared/model/Mountain';

const LAYER_IDS = ['satellite', 'terrain', 'trails'];
const BASE_MAP_IDS = ['satellite', 'standard'];
const DEFAULTS: UserSettings = {
  visibility: { satellite: true, terrain: true, trails: true },
  exaggeration: 1.3,
  baseMap: 'satellite',
};

describe('SettingsCodec', () => {
  it('버전 필드를 붙여 직렬화하고 undefined 항목은 뺀다', () => {
    expect(
      encodeSettings({
        visibility: { satellite: false, terrain: undefined, trails: true },
        exaggeration: 1.5,
        baseMap: 'standard',
      }),
    ).toEqual({
      version: SETTINGS_VERSION,
      visibility: { satellite: false, trails: true },
      exaggeration: 1.5,
      baseMap: 'standard',
    });
    expect(SETTINGS_VERSION).toBe(1);
  });

  it('직렬화 → 역직렬화 왕복', () => {
    const settings: UserSettings = {
      visibility: { satellite: false, terrain: true, trails: false },
      exaggeration: 1.8,
      baseMap: 'standard',
    };

    expect(decodeSettings(encodeSettings(settings), LAYER_IDS, DEFAULTS, BASE_MAP_IDS)).toEqual(settings);
  });

  it('알 수 없는 키와 불리언 아닌 값은 무시하고 기본값을 유지한다', () => {
    const decoded = decodeSettings(
      { version: 1, visibility: { satellite: false, terrain: 'no', unknown: false }, exaggeration: 1.2 },
      LAYER_IDS,
      DEFAULTS,
      BASE_MAP_IDS,
    );

    expect(decoded).toEqual({
      visibility: { satellite: false, terrain: true, trails: true },
      exaggeration: 1.2,
      baseMap: 'satellite',
    });
    expect(Object.keys(decoded.visibility)).toEqual(['satellite', 'terrain', 'trails']);
  });

  it('과장은 1.0–2.0으로 clamp하고 유한수가 아니면 기본값', () => {
    expect(decodeSettings({ exaggeration: 5 }, LAYER_IDS, DEFAULTS, BASE_MAP_IDS).exaggeration).toBe(2);
    expect(decodeSettings({ exaggeration: 0.2 }, LAYER_IDS, DEFAULTS, BASE_MAP_IDS).exaggeration).toBe(1);
    expect(decodeSettings({ exaggeration: Number.NaN }, LAYER_IDS, DEFAULTS, BASE_MAP_IDS).exaggeration).toBe(
      1.3,
    );
    expect(decodeSettings({ exaggeration: Infinity }, LAYER_IDS, DEFAULTS, BASE_MAP_IDS).exaggeration).toBe(
      1.3,
    );
    expect(decodeSettings({ exaggeration: '1.5' }, LAYER_IDS, DEFAULTS, BASE_MAP_IDS).exaggeration).toBe(1.3);
  });

  it.each([null, undefined, 'x', 3, [], [{ visibility: {} }]])('객체가 아니면 기본값: %s', (raw) => {
    expect(decodeSettings(raw, LAYER_IDS, DEFAULTS, BASE_MAP_IDS)).toEqual(DEFAULTS);
  });

  it('visibility가 객체가 아니면 기본 표시 여부를 쓴다', () => {
    expect(
      decodeSettings({ visibility: [false], exaggeration: 1.5 }, LAYER_IDS, DEFAULTS, BASE_MAP_IDS),
    ).toEqual({
      visibility: DEFAULTS.visibility,
      exaggeration: 1.5,
      baseMap: 'satellite',
    });
  });

  it('배경 지도는 아는 값만 받고, 없거나(이전 저장분) 모르는 값·문자열이 아니면 기본값', () => {
    const decode = (raw: unknown): string => decodeSettings(raw, LAYER_IDS, DEFAULTS, BASE_MAP_IDS).baseMap;

    expect(decode({ baseMap: 'standard' })).toBe('standard');
    expect(decode({ baseMap: 'satellite' })).toBe('satellite');
    expect(decode({ version: 1, visibility: {}, exaggeration: 1.3 })).toBe('satellite');
    expect(decode({ baseMap: 'topo' })).toBe('satellite');
    expect(decode({ baseMap: 'toString' })).toBe('satellite');
    expect(decode({ baseMap: 1 })).toBe('satellite');
    expect(decode({ baseMap: ['standard'] })).toBe('satellite');
    expect(decode({ baseMap: null })).toBe('satellite');
    expect(decodeSettings({}, LAYER_IDS, { ...DEFAULTS, baseMap: 'standard' }, BASE_MAP_IDS).baseMap).toBe(
      'standard',
    );
  });

  it('결과는 기본값 객체와 분리된 사본이다', () => {
    const decoded = decodeSettings({}, LAYER_IDS, DEFAULTS, BASE_MAP_IDS);

    decoded.visibility.satellite = false;

    expect(DEFAULTS.visibility.satellite).toBe(true);
  });
});

const MOUNTAIN_WITHOUT_NAME_EN: Mountain = {
  id: 'bukhansan',
  name: '북한산',
  elevation: 836,
  region: '서울',
  summit: { lng: 126.9779, lat: 37.6584 },
};

const MOUNTAIN: Mountain = {
  id: 'bukhansan',
  name: '북한산',
  nameEn: 'Bukhansan',
  elevation: 836,
  region: '서울',
  summit: { lng: 126.9779, lat: 37.6584 },
};

describe('MountainCodec', () => {
  it('올바른 산은 알려진 필드만 복사해 돌려준다', () => {
    expect(decodeMountain({ ...MOUNTAIN, extra: 'x', summit: { ...MOUNTAIN.summit, z: 1 } })).toEqual(
      MOUNTAIN,
    );
  });

  it('nameEn은 선택이며 region은 빈 문자열을 허용한다', () => {
    const withoutNameEn = MOUNTAIN_WITHOUT_NAME_EN;

    expect(decodeMountain(withoutNameEn)).toEqual(withoutNameEn);
    expect(decodeMountain({ ...withoutNameEn, nameEn: null })).toEqual(withoutNameEn);
    expect(decodeMountain({ ...MOUNTAIN, region: '' })).toEqual({ ...MOUNTAIN, region: '' });
  });

  it('길이 경계 200자는 허용한다', () => {
    const long = 'a'.repeat(200);

    expect(decodeMountain({ ...MOUNTAIN, id: long, name: long, region: long, nameEn: long })).not.toBeNull();
  });

  it.each([
    ['객체 아님', 'x'],
    ['배열', [MOUNTAIN]],
    ['빈 id', { ...MOUNTAIN, id: '' }],
    ['긴 id', { ...MOUNTAIN, id: 'a'.repeat(201) }],
    ['빈 이름', { ...MOUNTAIN, name: '' }],
    ['숫자 이름', { ...MOUNTAIN, name: 1 }],
    ['긴 지역', { ...MOUNTAIN, region: 'a'.repeat(201) }],
    ['지역 누락', { ...MOUNTAIN, region: undefined }],
    ['긴 영문명', { ...MOUNTAIN, nameEn: 'a'.repeat(201) }],
    ['숫자 영문명', { ...MOUNTAIN, nameEn: 3 }],
    ['고도 NaN', { ...MOUNTAIN, elevation: Number.NaN }],
    ['고도 문자열', { ...MOUNTAIN, elevation: '836' }],
    ['고도 하한 밖', { ...MOUNTAIN, elevation: -501 }],
    ['고도 상한 밖', { ...MOUNTAIN, elevation: 9001 }],
    ['경도 범위 밖', { ...MOUNTAIN, summit: { lng: 181, lat: 37 } }],
    ['위도 범위 밖', { ...MOUNTAIN, summit: { lng: 126, lat: -91 } }],
    ['좌표 무한대', { ...MOUNTAIN, summit: { lng: Infinity, lat: 37 } }],
    ['정상 누락', { ...MOUNTAIN, summit: null }],
  ])('형식이 깨지면 null: %s', (_label, raw) => {
    expect(decodeMountain(raw)).toBeNull();
  });

  it('encodeMountain은 알려진 필드만 남긴다', () => {
    const noisy = { ...MOUNTAIN, extra: 1, summit: { ...MOUNTAIN.summit, elevation: 3 } } as Mountain;

    expect(encodeMountain(noisy)).toEqual(MOUNTAIN);

    expect(Object.keys(encodeMountain(MOUNTAIN_WITHOUT_NAME_EN))).not.toContain('nameEn');
  });

  it('임시 산 id를 판별한다: GPX(gpx-)·동서트레일(ewt-) (F19)', () => {
    expect(isTransientMountainId('gpx-1234')).toBe(true);
    expect(isTransientMountainId('ewt-12')).toBe(true);
    expect(isTransientMountainId(toEastWestTrailMountainId(55))).toBe(true);
    expect(isTransientMountainId('bukhansan')).toBe(false);
    expect(isTransientMountainId('my-gpx-1')).toBe(false);
    expect(isTransientMountainId('my-ewt-1')).toBe(false);
    expect(isTransientMountainId('geo-1')).toBe(false);
  });
});
