import { describe, expect, it } from 'vitest';
import { parseOverpassResponse } from '@shared/domain/overpass/OverpassParser';
import { PoiKind } from '@shared/model/PoiKind';
import { SacScale } from '@shared/model/SacScale';
import { TrailKind } from '@shared/model/TrailKind';

const RESPONSE = {
  elements: [
    {
      type: 'way',
      id: 100,
      nodes: [1, 2, 3],
      geometry: [
        { lat: 37.65, lon: 126.98 },
        { lat: 37.651, lon: 126.981 },
        { lat: 37.652, lon: 126.982 },
      ],
      tags: { highway: 'path', name: '백운대 코스', sac_scale: 'mountain_hiking' },
    },
    {
      type: 'way',
      id: 101,
      nodes: [3, 4],
      geometry: [
        { lat: 37.652, lon: 126.982 },
        { lat: 37.653, lon: 126.983 },
      ],
      tags: { highway: 'steps' },
    },
    { type: 'way', id: 102, nodes: [9], geometry: [{ lat: 37, lon: 127 }], tags: { highway: 'path' } },
    { type: 'way', id: 103, nodes: [5, 6], geometry: [{ lat: 37, lon: 127 }, { lat: 37.1, lon: 127 }], tags: { highway: 'motorway' } },
    { type: 'way', id: 104, nodes: [5, 6], geometry: [{ lat: 37, lon: 127 }, { lat: 37.1, lon: 127 }], tags: { highway: 'path', access: 'private' } },
    { type: 'node', id: 200, lat: 37.6584, lon: 126.9779, tags: { natural: 'peak', name: '백운대', ele: '835.6' } },
    { type: 'node', id: 201, lat: 37.66, lon: 126.98, tags: { tourism: 'alpine_hut', name: '백운산장' } },
    { type: 'node', id: 202, lat: 37.66, lon: 126.98, tags: { natural: 'spring' } },
    { type: 'node', id: 203, lat: 37.66, lon: 126.98, tags: { tourism: 'viewpoint' } },
    { type: 'node', id: 204, lat: 37.66, lon: 126.98, tags: { amenity: 'shelter' } },
    { type: 'node', id: 205, lat: 37.66, lon: 126.98, tags: { amenity: 'parking' } },
    { type: 'node', id: 206, lat: 37.66, lon: 126.98, tags: { tourism: 'information', information: 'guidepost' } },
    { type: 'node', id: 207, lat: 37.66, lon: 126.98, tags: { shop: 'bakery' } },
    { type: 'node', id: 208, lat: 37.66, lon: 126.98, tags: { natural: 'peak', ele: 'abc' } },
  ],
};

describe('OverpassParser', () => {
  it('등산로 way를 Trail로 변환한다', () => {
    const { trails } = parseOverpassResponse(RESPONSE);

    expect(trails.map((trail) => trail.id)).toEqual(['way/100', 'way/101']);
    expect(trails[0]).toEqual({
      id: 'way/100',
      name: '백운대 코스',
      kind: TrailKind.PATH,
      sacScale: SacScale.MOUNTAIN_HIKING,
      points: [
        { lng: 126.98, lat: 37.65 },
        { lng: 126.981, lat: 37.651 },
        { lng: 126.982, lat: 37.652 },
      ],
      nodeIds: ['1', '2', '3'],
    });
    expect(trails[1]?.kind).toBe(TrailKind.STEPS);
    expect(trails[1]?.sacScale).toBeUndefined();
    expect(trails[1]?.name).toBeUndefined();
  });

  it('POI 노드를 종류별로 변환하고 알 수 없는 노드는 버린다', () => {
    const { pois } = parseOverpassResponse(RESPONSE);

    expect(pois.map((poi) => poi.kind)).toEqual([
      PoiKind.PEAK,
      PoiKind.HUT,
      PoiKind.SPRING,
      PoiKind.VIEWPOINT,
      PoiKind.SHELTER,
      PoiKind.PARKING,
      PoiKind.INFORMATION,
      PoiKind.PEAK,
    ]);
    expect(pois[0]).toEqual({
      id: 'node/200',
      kind: PoiKind.PEAK,
      name: '백운대',
      point: { lng: 126.9779, lat: 37.6584 },
      elevation: 835.6,
    });
    expect(pois.at(-1)?.elevation).toBeUndefined();
  });

  it('형식이 잘못된 응답은 빈 결과를 돌려준다', () => {
    expect(parseOverpassResponse(null)).toEqual({ trails: [], pois: [] });
    expect(parseOverpassResponse({})).toEqual({ trails: [], pois: [] });
    expect(parseOverpassResponse({ elements: 'x' })).toEqual({ trails: [], pois: [] });
  });
});
