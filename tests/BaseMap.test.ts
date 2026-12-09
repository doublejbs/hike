import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import {
  BASE_MAP_ATTRIBUTION,
  BASE_MAP_TILES_URL,
  PLACE_LABEL_LAYER_IDS,
  STANDARD_MAP_LAYER_IDS,
  createBaseMapSource,
  createPlaceLabelLayers,
  createStandardMapLayers,
} from '@renderer/map/BaseMapLayers';
import { MapLayerId } from '@renderer/map/MapLayerId';
import { MapSourceId } from '@renderer/map/MapSourceId';
import { createBaseStyle } from '@renderer/map/MapStyle';
import { BaseMapId } from '@renderer/model/BaseMapId';
import { createMobileMapStyle } from '@mobile/map/MobileMapStyle';
import { LayerId } from '@renderer/model/LayerId';
import { getDefaultLayerSettings, useLayerStore } from '@renderer/state/LayerStore';
import { getNextBaseMapId, resolveBaseMapVisibility } from '@renderer/util/BaseMapVisibility';

const LABEL_FONT = ['Noto Sans Regular'];

describe('배경 지도 표시 판정 (F15)', () => {
  it('위성 배경: 위성만 보이고 일반 지도 면·선은 숨긴다', () => {
    expect(
      resolveBaseMapVisibility({ baseMap: BaseMapId.SATELLITE, isBaseMapOn: true, isPlaceLabelsOn: true }),
    ).toEqual({ isSatelliteVisible: true, isStandardVisible: false, isPlaceLabelsVisible: true });
  });

  it('일반 지도 배경: 일반 지도만 보인다', () => {
    expect(
      resolveBaseMapVisibility({ baseMap: BaseMapId.STANDARD, isBaseMapOn: true, isPlaceLabelsOn: false }),
    ).toEqual({ isSatelliteVisible: false, isStandardVisible: true, isPlaceLabelsVisible: false });
  });

  it.each([BaseMapId.SATELLITE, BaseMapId.STANDARD])(
    '배경 지도를 끄면 %s 배경도 숨기고 지명은 토글을 따른다',
    (baseMap) => {
      expect(resolveBaseMapVisibility({ baseMap, isBaseMapOn: false, isPlaceLabelsOn: true })).toEqual({
        isSatelliteVisible: false,
        isStandardVisible: false,
        isPlaceLabelsVisible: true,
      });
    },
  );
});

describe('배경 지도 선택 버튼의 방향키 이동 (F15)', () => {
  it('다음·이전으로 옮기고 끝에서 돌아온다', () => {
    expect(getNextBaseMapId(BaseMapId.SATELLITE, 1)).toBe(BaseMapId.STANDARD);
    expect(getNextBaseMapId(BaseMapId.STANDARD, 1)).toBe(BaseMapId.SATELLITE);
    expect(getNextBaseMapId(BaseMapId.SATELLITE, -1)).toBe(BaseMapId.STANDARD);
    expect(getNextBaseMapId(BaseMapId.STANDARD, -1)).toBe(BaseMapId.SATELLITE);
  });
});

describe('일반 지도·지명 레이어 정의 (F15)', () => {
  const standardLayers = createStandardMapLayers();
  const labelLayers = createPlaceLabelLayers(LABEL_FONT);

  it('벡터 소스는 OpenFreeMap TileJSON 하나이고 출처 문구를 단다', () => {
    expect(BASE_MAP_TILES_URL).toBe('https://tiles.openfreemap.org/planet');
    expect(createBaseMapSource()).toEqual({
      type: 'vector',
      url: BASE_MAP_TILES_URL,
      attribution: BASE_MAP_ATTRIBUTION,
    });
    expect(BASE_MAP_ATTRIBUTION).toContain('© OpenMapTiles');
  });

  it('레이어 id 묶음이 정의와 순서까지 일치하고 겹치지 않는다', () => {
    expect(standardLayers.map((layer) => layer.id)).toEqual(STANDARD_MAP_LAYER_IDS);
    expect(labelLayers.map((layer) => layer.id)).toEqual(PLACE_LABEL_LAYER_IDS);

    const ids = [...STANDARD_MAP_LAYER_IDS, ...PLACE_LABEL_LAYER_IDS];

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('전체 스타일이 MapLibre 스타일 스펙 검사를 통과한다 (표현식·필터 오류 없음)', () => {
    expect(validateStyleMin(createBaseStyle(1.3)).map((error) => error.message)).toEqual([]);
  });

  it('스타일 레이어 순서: 일반 지도는 바탕과 위성 사이, 지명은 입체·선택 표시 위이자 POI·사진 심볼 아래', () => {
    const style = createBaseStyle(1.3);
    const order = style.layers.map((layer) => layer.id);
    const indexOf = (id: MapLayerId): number => order.indexOf(id);

    expect(style.sources[MapSourceId.BASE_MAP]).toEqual(createBaseMapSource());
    expect(order.slice(indexOf(MapLayerId.BACKGROUND) + 1, indexOf(MapLayerId.SATELLITE))).toEqual(
      STANDARD_MAP_LAYER_IDS,
    );
    expect(order.slice(indexOf(MapLayerId.SELECTION_POINT) + 1, indexOf(MapLayerId.SELECTION_ENDPOINT))).toEqual(
      PLACE_LABEL_LAYER_IDS,
    );
    // 고른 등산로 끝점 원(F26)은 지명 위·POI 심볼 바로 아래, 글자는 POI 심볼 바로 위 (봉우리 아이콘에 가리지 않게)
    expect(indexOf(MapLayerId.SELECTION_ENDPOINT) + 1).toBe(indexOf(MapLayerId.POI_SYMBOL));
    expect(indexOf(MapLayerId.SELECTION_ENDPOINT_LABEL)).toBe(indexOf(MapLayerId.POI_SYMBOL) + 1);
    expect(indexOf(MapLayerId.TREE_CROWN_TOP)).toBeLessThan(indexOf(PLACE_LABEL_LAYER_IDS[0]));
    expect(indexOf(MapLayerId.POI_SYMBOL)).toBeLessThan(indexOf(MapLayerId.PHOTO_SYMBOL));
    // 고른 탈출로(F28): 점선은 경로 선·급경사 구간(F29) 바로 위, 하산 지점 원·이름은 끝점 글자 바로 위
    expect(indexOf(MapLayerId.ESCAPE_ROUTE_LINE)).toBe(indexOf(MapLayerId.STEEP_SECTION_SELECTED_LINE) + 1);
    expect(indexOf(MapLayerId.ESCAPE_ROUTE_EXIT)).toBe(indexOf(MapLayerId.SELECTION_ENDPOINT_LABEL) + 1);
    expect(indexOf(MapLayerId.ESCAPE_ROUTE_EXIT_LABEL)).toBe(indexOf(MapLayerId.ESCAPE_ROUTE_EXIT) + 1);
  });

  it('지명은 구(borough)·섬(island)까지, 소로는 보행자 도로(pedestrian)까지 포함한다', () => {
    const labelFilters = JSON.stringify(labelLayers.map((layer) => layer.filter));
    const standardFilters = JSON.stringify(
      standardLayers.map((layer) => ('filter' in layer ? layer.filter : null)),
    );

    for (const placeClass of [
      'city',
      'town',
      'village',
      'suburb',
      'quarter',
      'neighbourhood',
      'borough',
      'island',
    ]) {
      expect(labelFilters).toContain(`"${placeClass}"`);
    }

    expect(standardFilters).toContain('"pedestrian"');
  });

  it('일반 지도 레이어는 처음에 숨김이고, 땅 바탕 외에는 모두 벡터 소스의 source-layer를 쓴다', () => {
    for (const layer of standardLayers) {
      expect(layer.layout?.visibility).toBe('none');
      expect(layer.type).not.toBe('symbol');

      if (layer.type === 'background') {
        continue;
      }

      expect('source' in layer ? layer.source : undefined).toBe(MapSourceId.BASE_MAP);
      expect('source-layer' in layer ? layer['source-layer'] : undefined).toEqual(expect.any(String));
    }
  });

  it('도로·수면·행정 경계가 들어 있다', () => {
    const sourceLayers = new Set(
      standardLayers.map((layer) => ('source-layer' in layer ? layer['source-layer'] : undefined)),
    );

    for (const name of ['water', 'transportation', 'boundary']) {
      expect(sourceLayers.has(name)).toBe(true);
    }
  });

  it('지명 레이어는 모두 글자 심볼이고 한글 이름(name:ko)을 먼저, 없으면 현지 이름을 쓴다', () => {
    const sourceLayers = new Set<string | undefined>();

    for (const layer of labelLayers) {
      expect(layer.type).toBe('symbol');
      expect(layer.source).toBe(MapSourceId.BASE_MAP);
      expect(layer.layout?.['text-font']).toEqual(LABEL_FONT);
      expect(layer.layout?.visibility).not.toBe('none');
      expect(layer.layout?.['icon-image']).toBeUndefined();

      const textField = JSON.stringify(layer.layout?.['text-field']);

      expect(textField).toContain('["coalesce",["get","name:ko"],["get","name"]]');
      sourceLayers.add(layer['source-layer']);
    }

    for (const name of ['place', 'transportation_name', 'water_name', 'mountain_peak']) {
      expect(sourceLayers.has(name)).toBe(true);
    }
  });
});

describe('LayerStore 배경 지도 (F15)', () => {
  it('기본값은 위성영상 + 지명 켜짐이고, 고르면 바뀌며 reset으로 되돌아간다', () => {
    useLayerStore.getState().resetLayers();

    expect(getDefaultLayerSettings().baseMap).toBe(BaseMapId.SATELLITE);
    expect(getDefaultLayerSettings().visibility[LayerId.PLACE_LABELS]).toBe(true);
    expect(useLayerStore.getState().baseMap).toBe(BaseMapId.SATELLITE);

    useLayerStore.getState().setBaseMap(BaseMapId.STANDARD);

    expect(useLayerStore.getState().baseMap).toBe(BaseMapId.STANDARD);

    useLayerStore.getState().resetLayers();

    expect(useLayerStore.getState().baseMap).toBe(BaseMapId.SATELLITE);
  });

  it('applySettings가 배경 지도를 함께 적용한다', () => {
    useLayerStore.getState().resetLayers();
    useLayerStore.getState().applySettings({ ...getDefaultLayerSettings(), baseMap: BaseMapId.STANDARD });

    expect(useLayerStore.getState().baseMap).toBe(BaseMapId.STANDARD);

    useLayerStore.getState().resetLayers();
  });

  it('같은 배경을 다시 고르면 상태 객체를 바꾸지 않는다', () => {
    useLayerStore.getState().resetLayers();

    const before = useLayerStore.getState();

    useLayerStore.getState().setBaseMap(BaseMapId.SATELLITE);

    expect(useLayerStore.getState()).toBe(before);
  });
});

describe('탈출로 지도 레이어 (F28)', () => {
  const findLayer = (layers: ReturnType<typeof createBaseStyle>['layers'], id: MapLayerId) =>
    layers.find((layer) => layer.id === id);

  it('점선은 섹션 강조색(--warning-bright), 하산 지점 원은 따로 둔 초록', () => {
    const { layers } = createBaseStyle(1.5);
    const line = findLayer(layers, MapLayerId.ESCAPE_ROUTE_LINE);
    const exit = findLayer(layers, MapLayerId.ESCAPE_ROUTE_EXIT);

    expect(line?.type === 'line' ? line.paint?.['line-color'] : null).toBe('#EC9A3C');
    expect(exit?.type === 'circle' ? exit.paint?.['circle-color'] : null).toBe('#238551');
  });

  it('모바일 스타일에는 탈출로(F28)·경사 분석(F29) 소스·레이어가 없다 (모바일은 범위 밖) — 나머지는 그대로', () => {
    const desktop = createBaseStyle(1);
    const mobile = createMobileMapStyle();
    const desktopOnlyLayerIds = [
      MapLayerId.ESCAPE_ROUTE_LINE,
      MapLayerId.ESCAPE_ROUTE_EXIT,
      MapLayerId.ESCAPE_ROUTE_EXIT_LABEL,
      MapLayerId.STEEP_SECTION_LINE,
      MapLayerId.STEEP_SECTION_SELECTED_LINE,
      MapLayerId.COMPARE_ROUTE_LINE,
    ];

    expect(mobile.sources[MapSourceId.ESCAPE_ROUTE]).toBeUndefined();
    expect(mobile.sources[MapSourceId.STEEP_SECTIONS]).toBeUndefined();
    expect(mobile.sources[MapSourceId.COMPARE_ROUTE]).toBeUndefined();
    expect(mobile.layers.map((layer) => layer.id)).toEqual(
      desktop.layers.map((layer) => layer.id).filter((id) => !desktopOnlyLayerIds.includes(id as MapLayerId)),
    );
    expect(mobile.terrain).toBeUndefined();
    expect(validateStyleMin(mobile)).toEqual([]);
  });
});

describe('경사 분석 지도 레이어 (F29)', () => {
  const findLayer = (layers: ReturnType<typeof createBaseStyle>['layers'], id: MapLayerId) =>
    layers.find((layer) => layer.id === id);

  it('급경사 구간 선은 경로 선 바로 위, 고른 구간 선은 그 위 — 비교 경로 선은 경로 선(테두리) 바로 아래', () => {
    const style = createBaseStyle(1.3);
    const order = style.layers.map((layer) => layer.id);
    const indexOf = (id: MapLayerId): number => order.indexOf(id);

    expect(style.sources[MapSourceId.STEEP_SECTIONS]).toEqual({ type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    expect(style.sources[MapSourceId.COMPARE_ROUTE]).toEqual({ type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    expect(indexOf(MapLayerId.STEEP_SECTION_LINE)).toBe(indexOf(MapLayerId.ROUTE_LINE) + 1);
    expect(indexOf(MapLayerId.STEEP_SECTION_SELECTED_LINE)).toBe(indexOf(MapLayerId.STEEP_SECTION_LINE) + 1);
    expect(indexOf(MapLayerId.COMPARE_ROUTE_LINE)).toBe(indexOf(MapLayerId.ROUTE_CASING) - 1);
  });

  it('급경사 선은 차트 급경사 색, 고른 구간만 selected 속성으로 굵게, 비교 경로는 회청색 점선', () => {
    const { layers } = createBaseStyle(1.5);
    const steep = findLayer(layers, MapLayerId.STEEP_SECTION_LINE);
    const selected = findLayer(layers, MapLayerId.STEEP_SECTION_SELECTED_LINE);
    const compare = findLayer(layers, MapLayerId.COMPARE_ROUTE_LINE);

    expect(steep?.type === 'line' ? steep.paint?.['line-color'] : null).toBe('#E76A6E');
    expect(selected?.type === 'line' ? selected.paint?.['line-color'] : null).toBe('#E76A6E');
    expect(selected?.type === 'line' ? selected.filter : null).toEqual(['==', ['get', 'selected'], true]);
    expect(compare?.type === 'line' ? compare.paint?.['line-color'] : null).toBe('#8F99A8');
    expect(compare?.type === 'line' ? compare.paint?.['line-dasharray'] : null).toEqual([2, 2]);
  });
});
