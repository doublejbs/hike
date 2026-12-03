import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BUILDING_HEIGHT,
  MAX_BUILDINGS,
  parseBuildingHeight,
  parseBuildingResponse,
} from '@shared/domain/overpass/BuildingParser';

const SQUARE = [
  { lat: 37.65, lon: 126.98 },
  { lat: 37.65, lon: 126.9801 },
  { lat: 37.6501, lon: 126.9801 },
  { lat: 37.6501, lon: 126.98 },
  { lat: 37.65, lon: 126.98 },
];

const createWay = (id: number, tags: Record<string, unknown>, geometry: unknown = SQUARE) => ({
  type: 'way',
  id,
  geometry,
  tags: { building: 'yes', ...tags },
});

describe('BuildingParser', () => {
  it('닫힌 건물 외곽선을 Building으로 바꾼다', () => {
    const buildings = parseBuildingResponse({ elements: [createWay(10, { name: '도선사', height: '9' })] });

    expect(buildings).toEqual([
      {
        id: 'way/10',
        name: '도선사',
        height: 9,
        ring: SQUARE.map((point) => ({ lng: point.lon, lat: point.lat })),
      },
    ]);
  });

  it('이름이 없으면 name 필드를 두지 않는다', () => {
    const [building] = parseBuildingResponse({ elements: [createWay(11, {})] });

    expect(building).toBeDefined();
    expect(building).not.toHaveProperty('name');
  });

  it('높이는 height 태그 → building:levels × 3 → 기본값 순으로 정하고 2–150 m로 자른다', () => {
    expect(parseBuildingHeight({ height: '12' })).toBe(12);
    expect(parseBuildingHeight({ height: '12 m' })).toBe(12);
    expect(parseBuildingHeight({ height: '7.5m' })).toBe(7.5);
    expect(parseBuildingHeight({ height: '4,5' })).toBe(4.5);
    expect(parseBuildingHeight({ 'building:levels': '4' })).toBe(12);
    expect(parseBuildingHeight({ height: 'tall', 'building:levels': '2' })).toBe(6);
    expect(parseBuildingHeight({ height: '-3', 'building:levels': '0' })).toBe(DEFAULT_BUILDING_HEIGHT);
    expect(parseBuildingHeight({})).toBe(DEFAULT_BUILDING_HEIGHT);
    expect(parseBuildingHeight({ height: '0.5' })).toBe(2);
    expect(parseBuildingHeight({ height: '900' })).toBe(150);
    expect(parseBuildingHeight({ 'building:levels': '80' })).toBe(150);
  });

  it('열린 링·점 부족·좌표 오류·건물 태그 없는 요소는 제외한다', () => {
    const open = SQUARE.slice(0, 4);
    const triangle = [SQUARE[0], SQUARE[1], SQUARE[0]];
    const broken = [...SQUARE.slice(0, 2), { lat: 'x', lon: 126.98 }, ...SQUARE.slice(3)];
    const buildings = parseBuildingResponse({
      elements: [
        createWay(1, {}, open),
        createWay(2, {}, triangle),
        createWay(3, {}, broken),
        createWay(4, {}, null),
        { type: 'way', id: 5, geometry: SQUARE, tags: { highway: 'path' } },
        { type: 'way', id: 6, geometry: SQUARE, tags: { building: 'no' } },
        { type: 'node', id: 7, lat: 37, lon: 127, tags: { building: 'yes' } },
        { type: 'way', id: 'x', geometry: SQUARE, tags: { building: 'yes' } },
        null,
        'garbage',
        createWay(8, {}),
      ],
    });

    expect(buildings.map((building) => building.id)).toEqual(['way/8']);
  });

  it('비정상 응답은 빈 배열이다', () => {
    expect(parseBuildingResponse(null)).toEqual([]);
    expect(parseBuildingResponse({})).toEqual([]);
    expect(parseBuildingResponse({ elements: 'nope' })).toEqual([]);
  });

  it('같은 id는 한 번만 넣고 최대 개수를 넘지 않는다', () => {
    const elements = Array.from({ length: MAX_BUILDINGS + 50 }, (_, index) => createWay(index, {}));
    const buildings = parseBuildingResponse({ elements: [...elements, createWay(0, {})] });

    expect(buildings).toHaveLength(MAX_BUILDINGS);
    expect(new Set(buildings.map((building) => building.id)).size).toBe(MAX_BUILDINGS);
    expect(parseBuildingResponse({ elements: elements.slice(0, 20) }, 5)).toHaveLength(5);
  });
});
