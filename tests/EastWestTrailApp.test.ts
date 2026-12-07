import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { LineLayerSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeSettings } from '@shared/cloud/SettingsCodec';
import type { EastWestTrailData, EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';
import { isEastWestTrailData } from '@shared/domain/eastwesttrail/EastWestTrail';
import bundledData from '@shared/data/EastWestTrail.json';
import { buildEastWestTrailCollection } from '@renderer/map/FeatureBuilders';
import { MapLayerId } from '@renderer/map/MapLayerId';
import { MapSourceId } from '@renderer/map/MapSourceId';
import { createBaseStyle } from '@renderer/map/MapStyle';
import { LAYER_GROUPS } from '@renderer/map/useLayerControlSync';
import { INTERACTIVE_LAYERS } from '@renderer/map/useMapPointerHandlers';
import { BaseMapId } from '@renderer/model/BaseMapId';
import { LayerId } from '@renderer/model/LayerId';
import { LoadState } from '@renderer/model/LoadState';
import { buildEastWestTrailRoute, canOpenEastWestTrailFromMap } from '@renderer/service/EastWestTrailPlan';
import { loadEastWestTrail } from '@renderer/service/EastWestTrailLoader';
import { useEastWestTrailStore } from '@renderer/state/EastWestTrailStore';
import { getDefaultLayerSettings, useLayerStore } from '@renderer/state/LayerStore';
import {
  EAST_WEST_TRAIL_MAP_CLICK_BLOCKED_MESSAGE,
  formatEastWestTrailKm,
  formatEastWestTrailLoadedMessage,
  formatEastWestTrailRegions,
  formatEastWestTrailRouteName,
  formatEastWestTrailSectionLabel,
} from '@renderer/util/EastWestTrailFormat';
import { EAST_WEST_TRAIL_SECTIONS } from '../scripts/east-west-trail/EastWestTrailSections';
import type { EastWestTrailSectionInfo } from '../scripts/east-west-trail/EastWestTrailSections';

const createSection = (extra: Partial<EastWestTrailSection> = {}): EastWestTrailSection => ({
  number: 4,
  via: ['태안읍행정복지센터', '흥주사', '오석산', '팔봉산주차장'],
  officialKm: 14.7,
  regions: ['태안군', '서산시'],
  lengthKm: 15.1,
  path: [
    [126.3, 36.7],
    [126.32, 36.72],
    [126.35, 36.75],
    [126.4, 36.78],
    [126.45, 36.8],
  ],
  ...extra,
});

const createData = (sections: EastWestTrailSection[] = [createSection()]): unknown => ({
  version: 1,
  builtAt: '2026-12-07T00:00:00.000Z',
  referenceDate: '2026-10-01',
  sections,
});

const resetStore = (): void => {
  useEastWestTrailStore.getState().setSections([], LoadState.IDLE);
};

describe('동서트레일 레이어 설정 (F19)', () => {
  it('LayerId.EAST_WEST_TRAIL 값은 east-west-trail이고 기본으로 켜져 있다', () => {
    expect(LayerId.EAST_WEST_TRAIL).toBe('east-west-trail');
    expect(getDefaultLayerSettings().visibility[LayerId.EAST_WEST_TRAIL]).toBe(true);

    useLayerStore.getState().resetLayers();

    expect(useLayerStore.getState().visibility[LayerId.EAST_WEST_TRAIL]).toBe(true);
  });

  it('계정 설정에 저장된 값을 읽고, 없거나 불리언이 아니면 기본값(켜짐)을 쓴다', () => {
    const knownIds = Object.values(LayerId);
    const defaults = getDefaultLayerSettings();
    const baseMaps = Object.values(BaseMapId);

    expect(
      decodeSettings(
        { version: 1, visibility: { 'east-west-trail': false }, exaggeration: 1.3 },
        knownIds,
        defaults,
        baseMaps,
      ).visibility[LayerId.EAST_WEST_TRAIL],
    ).toBe(false);
    expect(
      decodeSettings({ version: 1, visibility: {}, exaggeration: 1.3 }, knownIds, defaults, baseMaps)
        .visibility[LayerId.EAST_WEST_TRAIL],
    ).toBe(true);
    expect(
      decodeSettings(
        { version: 1, visibility: { 'east-west-trail': 'no' }, exaggeration: 1.3 },
        knownIds,
        defaults,
        baseMaps,
      ).visibility[LayerId.EAST_WEST_TRAIL],
    ).toBe(true);
  });

  it('applySettings가 동서트레일 표시 여부를 적용한다', () => {
    useLayerStore.getState().resetLayers();
    useLayerStore.getState().applySettings({
      ...getDefaultLayerSettings(),
      visibility: { [LayerId.EAST_WEST_TRAIL]: false },
    });

    expect(useLayerStore.getState().visibility[LayerId.EAST_WEST_TRAIL]).toBe(false);

    useLayerStore.getState().resetLayers();
  });
});

describe('동서트레일 지도 소스·레이어 (F19)', () => {
  it('구간마다 LineString 하나, 속성 number', () => {
    const collection = buildEastWestTrailCollection([
      createSection({ number: 1 }),
      createSection({
        number: 2,
        path: [
          [127, 36],
          [127.1, 36.1],
        ],
      }),
    ]);

    expect(collection.type).toBe('FeatureCollection');
    expect(collection.features).toHaveLength(2);
    expect(collection.features[0]?.geometry).toEqual({
      type: 'LineString',
      coordinates: createSection().path,
    });
    expect(collection.features[0]?.properties).toEqual({ number: 1 });
    expect(collection.features[1]?.geometry.coordinates).toEqual([
      [127, 36],
      [127.1, 36.1],
    ]);
    expect(collection.features[1]?.properties).toEqual({ number: 2 });
  });

  it('빈 목록이면 빈 컬렉션', () => {
    expect(buildEastWestTrailCollection([]).features).toEqual([]);
  });

  it('입력 좌표 배열을 공유하지 않는다 (지도 쪽 변경이 데이터에 번지지 않게)', () => {
    const section = createSection();
    const collection = buildEastWestTrailCollection([section]);

    expect(collection.features[0]?.geometry.coordinates).not.toBe(section.path);
  });

  it('스타일: 소스가 있고, 레이어 순서는 등산로 선 위 · 선택·경로 강조 아래이며 스펙 검사를 통과한다', () => {
    const style = createBaseStyle(1.3);
    const order = style.layers.map((layer) => layer.id);
    const indexOf = (id: MapLayerId): number => order.indexOf(id);

    expect(style.sources[MapSourceId.EAST_WEST_TRAIL]).toMatchObject({ type: 'geojson' });
    expect(validateStyleMin(style).map((error) => error.message)).toEqual([]);

    const casing = indexOf(MapLayerId.EAST_WEST_TRAIL_CASING);
    const line = indexOf(MapLayerId.EAST_WEST_TRAIL_LINE);
    const label = indexOf(MapLayerId.EAST_WEST_TRAIL_LABEL);

    expect(casing).toBeGreaterThan(indexOf(MapLayerId.TRAIL_LINE));
    expect(casing).toBeGreaterThan(indexOf(MapLayerId.TRAIL_HIT));
    expect(line).toBeGreaterThan(casing);
    expect(label).toBeGreaterThan(line);
    expect(label).toBeLessThan(indexOf(MapLayerId.SELECTION_LINE));
    expect(label).toBeLessThan(indexOf(MapLayerId.ROUTE_CASING));

    const hit = indexOf(MapLayerId.EAST_WEST_TRAIL_HIT);

    expect(hit).toBeGreaterThan(line);
    expect(hit).toBeLessThan(indexOf(MapLayerId.SELECTION_LINE));
    expect(hit).toBeLessThan(indexOf(MapLayerId.ROUTE_CASING));
  });

  it('클릭 판정용 투명 선: 등산로 TRAIL_HIT과 같은 폭, 불투명도 0, 레이어 토글·클릭 대상에 포함', () => {
    const style = createBaseStyle(1.3);
    const findLayer = (id: MapLayerId) => style.layers.find((layer) => layer.id === id) as LineLayerSpecification;
    const hit = findLayer(MapLayerId.EAST_WEST_TRAIL_HIT);
    const trailHit = findLayer(MapLayerId.TRAIL_HIT);
    const group = LAYER_GROUPS.find(([layerId]) => layerId === LayerId.EAST_WEST_TRAIL)?.[1] ?? [];

    expect(hit.type).toBe('line');
    expect(hit.source).toBe(MapSourceId.EAST_WEST_TRAIL);
    expect(hit.paint?.['line-opacity']).toBe(0);
    expect(hit.paint?.['line-width']).toEqual(trailHit.paint?.['line-width']);
    expect(group).toContain(MapLayerId.EAST_WEST_TRAIL_HIT);
    expect(INTERACTIVE_LAYERS).toContain(MapLayerId.EAST_WEST_TRAIL_HIT);
    // 보이는 선이 아니라 넓은 투명 선으로 판정한다
    expect(INTERACTIVE_LAYERS).not.toContain(MapLayerId.EAST_WEST_TRAIL_LINE);
  });

  it('선은 등산로 선보다 굵고, 글자는 줌 9 이상에서 선을 따라 `N구간`을 쓴다', () => {
    const style = createBaseStyle(1.3);
    const findLayer = (id: MapLayerId) => style.layers.find((layer) => layer.id === id);
    const line = findLayer(MapLayerId.EAST_WEST_TRAIL_LINE) as LineLayerSpecification;
    const trail = findLayer(MapLayerId.TRAIL_LINE) as LineLayerSpecification;
    const label = findLayer(MapLayerId.EAST_WEST_TRAIL_LABEL) as SymbolLayerSpecification;
    const poi = findLayer(MapLayerId.POI_SYMBOL) as SymbolLayerSpecification;
    const widthAt = (width: unknown, zoom: number): number => {
      const stops = (width as unknown[]).slice(3) as number[];
      const index = stops.indexOf(zoom);

      return stops[index + 1] ?? Number.NaN;
    };

    expect(line.source).toBe(MapSourceId.EAST_WEST_TRAIL);
    expect(typeof line.paint?.['line-color']).toBe('string');

    for (const zoom of [11, 14, 17]) {
      expect(widthAt(line.paint?.['line-width'], zoom)).toBeGreaterThan(
        widthAt(trail.paint?.['line-width'], zoom),
      );
    }

    expect(label.type).toBe('symbol');
    expect(label.minzoom).toBe(9);
    expect(label.layout?.['symbol-placement']).toBe('line');
    expect(label.layout?.['text-font']).toEqual(poi.layout?.['text-font']);
    expect(JSON.stringify(label.layout?.['text-field'])).toContain('구간');
  });
});

describe('동서트레일 목록 문구 (F19)', () => {
  it('행: N구간 · 시작 → 끝 · 공식 km · 시·군·구', () => {
    const section = createSection();

    expect(formatEastWestTrailSectionLabel(section)).toBe('4구간');
    expect(formatEastWestTrailKm(section)).toBe('14.7');
    expect(formatEastWestTrailKm(createSection({ officialKm: 14 }))).toBe('14.0');
    expect(formatEastWestTrailRegions(section)).toBe('태안군, 서산시');
    expect(formatEastWestTrailRegions(createSection({ regions: ['봉화군'] }))).toBe('봉화군');
  });

  it('경로 이름과 성공 토스트', () => {
    const section = createSection();

    expect(formatEastWestTrailRouteName(section)).toBe(
      '동서트레일 4구간 (태안읍행정복지센터 → 팔봉산주차장)',
    );
    expect(formatEastWestTrailLoadedMessage(section)).toBe('동서트레일 4구간을 경로로 불러왔습니다.');
  });
});

describe('동서트레일 구간 → 경로 (F19)', () => {
  it('임시 산: ewt-N, 이름, 시·군·구, 고도 0, 정상 = path 가운데 점', () => {
    const { mountain } = buildEastWestTrailRoute(createSection());

    expect(mountain).toEqual({
      id: 'ewt-4',
      name: '동서트레일 4구간',
      region: '태안군, 서산시',
      elevation: 0,
      summit: { lng: 126.35, lat: 36.75 },
    });
  });

  it('점이 짝수 개면 가운데 두 점 중 뒤쪽 (floor(length / 2))', () => {
    const { mountain } = buildEastWestTrailRoute(
      createSection({
        path: [
          [127, 36],
          [127.1, 36.1],
          [127.2, 36.2],
          [127.3, 36.3],
        ],
      }),
    );

    expect(mountain.summit).toEqual({ lng: 127.2, lat: 36.2 });
  });

  it('경로: 이름·고도 0 경로(DEM 샘플링)·시작과 끝 두 웨이포인트', () => {
    const section = createSection();
    const route = buildEastWestTrailRoute(section);

    expect(route.name).toBe('동서트레일 4구간 (태안읍행정복지센터 → 팔봉산주차장)');
    expect(route.path).toHaveLength(section.path.length);
    expect(route.path[0]).toEqual({ lng: 126.3, lat: 36.7, elevation: 0 });
    expect(route.path.every((point) => point.elevation === 0)).toBe(true);
    expect(route.waypoints).toEqual([
      { lng: 126.3, lat: 36.7 },
      { lng: 126.45, lat: 36.8 },
    ]);
  });
});

describe('동서트레일 지도 클릭으로 열기 판정 (F19)', () => {
  it('현재 경로가 없으면 연다 (산을 고른 상태여도)', () => {
    expect(canOpenEastWestTrailFromMap({ mountainId: null, hasRoute: false, planId: null })).toBe(true);
    expect(canOpenEastWestTrailFromMap({ mountainId: 'bukhan', hasRoute: false, planId: null })).toBe(true);
  });

  it('저장하지 않은 동서트레일 구간이 열려 있으면 연다', () => {
    expect(canOpenEastWestTrailFromMap({ mountainId: 'ewt-4', hasRoute: true, planId: null })).toBe(true);
  });

  it('그린 경로·GPX·저장한 계획(동서트레일 구간 포함)이 열려 있으면 열지 않는다', () => {
    expect(canOpenEastWestTrailFromMap({ mountainId: 'bukhan', hasRoute: true, planId: null })).toBe(false);
    expect(canOpenEastWestTrailFromMap({ mountainId: 'gpx-abc', hasRoute: true, planId: null })).toBe(false);
    expect(canOpenEastWestTrailFromMap({ mountainId: 'bukhan', hasRoute: true, planId: 'plan-1' })).toBe(false);
    expect(canOpenEastWestTrailFromMap({ mountainId: 'ewt-4', hasRoute: true, planId: 'plan-1' })).toBe(false);
    expect(canOpenEastWestTrailFromMap({ mountainId: null, hasRoute: true, planId: null })).toBe(false);
  });

  it('열지 않을 때 안내 문구', () => {
    expect(EAST_WEST_TRAIL_MAP_CLICK_BLOCKED_MESSAGE).toBe('목록에서 구간을 고르면 현재 경로를 바꿉니다.');
  });
});

describe('앱에 묶은 동서트레일 JSON (F19)', () => {
  it('형식 검사를 통과하고 구간 번호·지점·공식 km·시·군·구가 코스정보 상수와 같다', () => {
    const data: unknown = bundledData;

    expect(isEastWestTrailData(data)).toBe(true);

    const { sections } = data as EastWestTrailData;
    const pickInfo = ({ number, via, officialKm, regions }: EastWestTrailSectionInfo) => ({
      number,
      via,
      officialKm,
      regions,
    });

    expect(sections.map((section) => section.number)).toEqual(
      EAST_WEST_TRAIL_SECTIONS.map((section) => section.number),
    );
    expect(sections.map(pickInfo)).toEqual(EAST_WEST_TRAIL_SECTIONS.map(pickInfo));
  });
});

describe('동서트레일 데이터 지연 로드 (F19)', () => {
  beforeEach(() => {
    resetStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetStore();
  });

  it('형식이 맞으면 구간을 싣고 READY', async () => {
    const sections = [createSection({ number: 1 }), createSection({ number: 2 })];

    await loadEastWestTrail(async () => createData(sections));

    expect(useEastWestTrailStore.getState().loadState).toBe(LoadState.READY);
    expect(useEastWestTrailStore.getState().sections.map((section) => section.number)).toEqual([1, 2]);
  });

  it('형식이 깨졌으면 [RIDGELINE] 경고를 남기고 빈 목록 + ERROR', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await loadEastWestTrail(async () => ({ version: 2, sections: [] }));

    expect(useEastWestTrailStore.getState().loadState).toBe(LoadState.ERROR);
    expect(useEastWestTrailStore.getState().sections).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('[RIDGELINE]');
  });

  it('불러오기 자체가 실패해도 경고 + 빈 목록 + ERROR (예외를 밖으로 던지지 않는다)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      loadEastWestTrail(async () => {
        throw new Error('chunk failed');
      }),
    ).resolves.toBeUndefined();

    expect(useEastWestTrailStore.getState().loadState).toBe(LoadState.ERROR);
    expect(useEastWestTrailStore.getState().sections).toEqual([]);
    expect(String(warn.mock.calls[0]?.[0])).toContain('[RIDGELINE]');
  });

  it('동시에 여러 번 불러도 한 번만 읽고, 이미 READY면 다시 읽지 않는다', async () => {
    const importData = vi.fn(async () => createData());

    await Promise.all([loadEastWestTrail(importData), loadEastWestTrail(importData)]);
    await loadEastWestTrail(importData);

    expect(importData).toHaveBeenCalledTimes(1);
    expect(useEastWestTrailStore.getState().loadState).toBe(LoadState.READY);
  });

  it('ERROR 뒤에는 다시 시도한다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await loadEastWestTrail(async () => null);

    expect(useEastWestTrailStore.getState().loadState).toBe(LoadState.ERROR);

    await loadEastWestTrail(async () => createData());

    expect(useEastWestTrailStore.getState().loadState).toBe(LoadState.READY);
  });

  it('기본 로더: 앱에 묶은 JSON(32구간)을 읽는다', async () => {
    await loadEastWestTrail();

    const { sections, loadState } = useEastWestTrailStore.getState();

    expect(loadState).toBe(LoadState.READY);
    expect(sections).toHaveLength(32);
    expect(sections[0]?.number).toBe(1);
    expect(sections.at(-1)?.number).toBe(55);
  });
});
