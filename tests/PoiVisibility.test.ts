import { describe, expect, it } from 'vitest';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import { buildPoiCollection } from '@renderer/map/FeatureBuilders';
import { isVisiblePoi, listVisiblePois } from '@renderer/util/PoiVisibility';

const createPoi = (id: string, kind: PoiKind): Poi => ({ id, kind, name: id, point: { lat: 37.6, lng: 127 } });

describe('PoiVisibility', () => {
  const pois = [createPoi('peak', PoiKind.PEAK), createPoi('parking', PoiKind.PARKING), createPoi('hut', PoiKind.HUT)];

  it('주차장만 숨긴다', () => {
    expect(Object.values(PoiKind).filter((kind) => !isVisiblePoi(createPoi('poi', kind)))).toEqual([PoiKind.PARKING]);
    expect(listVisiblePois(pois).map((poi) => poi.id)).toEqual(['peak', 'hut']);
  });

  it('지도 마커에 주차장을 그리지 않는다', () => {
    expect(buildPoiCollection(pois).features.map((feature) => feature.properties?.id)).toEqual(['peak', 'hut']);
  });
});
