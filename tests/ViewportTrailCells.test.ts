import { describe, expect, it } from 'vitest';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import { listTrailTileCellKeys } from '@shared/domain/trailtile/TrailTileFormat';
import { validateBoundingBox } from '@shared/validation/InputValidator';
import {
  VIEWPORT_TRAIL_MAX_CELLS_PER_SIDE,
  VIEWPORT_TRAIL_MIN_ZOOM,
  computeCoveredBounds,
  computeScreenCellWindow,
  computeViewportCellWindow,
  filterContentByCells,
  findMissingCellWindow,
  isCellKeyInWindow,
  isRequestInsideTrailTileCoverage,
  listPointCellKeys,
  listViewportCellKeys,
  mergeTrailContents,
  selectCellsToEvict,
  toViewportRequestBounds,
} from '@renderer/map/ViewportTrailCells';

const createTrail = (id: string, points: [number, number][]): Trail => ({
  id,
  kind: TrailKind.PATH,
  points: points.map(([lng, lat]) => ({ lng, lat })),
  nodeIds: points.map((_, index) => `${id}-${index}`),
});

const createPoi = (id: string, lng: number, lat: number): Poi => ({ id, kind: PoiKind.PEAK, point: { lng, lat } });

describe('화면 경계 → 칸 범위 (F24)', () => {
  it('격자에 맞춰 바깥쪽으로 넓힌다', () => {
    const cellWindow = computeViewportCellWindow({ south: 37.62, west: 126.95, north: 37.71, east: 127.03 }, 12);

    expect(cellWindow).toEqual({ westIndex: 1269, eastIndex: 1270, southIndex: 376, northIndex: 377 });
    expect(listViewportCellKeys(cellWindow!)).toEqual(['1269_376', '1270_376', '1269_377', '1270_377']);
  });

  it('끝이 정확히 칸 경계면 다음 칸은 넣지 않는다', () => {
    const cellWindow = computeViewportCellWindow({ south: 37.6, west: 127, north: 37.7, east: 127.1 }, 12);

    expect(cellWindow).toEqual({ westIndex: 1270, eastIndex: 1270, southIndex: 376, northIndex: 376 });
  });

  it('요청 상자는 칸 경계에 맞고 TrailTileFormat 칸 목록과 같다', () => {
    const cellWindow = { westIndex: 1269, eastIndex: 1270, southIndex: 376, northIndex: 377 };
    const bounds = toViewportRequestBounds(cellWindow);

    expect(bounds.south).toBeCloseTo(37.6, 9);
    expect(bounds.west).toBeCloseTo(126.9, 9);
    expect(bounds.north).toBeCloseTo(37.8, 6);
    expect(bounds.east).toBeCloseTo(127.1, 6);
    expect(listTrailTileCellKeys(bounds)).toEqual(listViewportCellKeys(cellWindow));
  });

  it('한 변이 0.5°를 넘으면 화면 중심 칸 기준 5칸으로 자르고, 요청 상자는 입력 검증을 통과한다', () => {
    const cellWindow = computeViewportCellWindow({ south: 36.0, west: 127.0, north: 37.46, east: 128.66 }, 11);

    expect(cellWindow).not.toBeNull();
    expect(cellWindow!.eastIndex - cellWindow!.westIndex + 1).toBe(VIEWPORT_TRAIL_MAX_CELLS_PER_SIDE);
    expect(cellWindow!.northIndex - cellWindow!.southIndex + 1).toBe(VIEWPORT_TRAIL_MAX_CELLS_PER_SIDE);
    // 중심 (127.83, 36.73) → 칸 1278·367이 가운데
    expect(cellWindow).toEqual({ westIndex: 1276, eastIndex: 1280, southIndex: 365, northIndex: 369 });
    expect(() => validateBoundingBox(toViewportRequestBounds(cellWindow!))).not.toThrow();
  });

  it('국내 범위의 모든 5칸 상자가 입력 검증 한도(0.5°)를 넘지 않는다 (부동소수 오차)', () => {
    for (let westIndex = 1245; westIndex < 1320; westIndex += 1) {
      for (let southIndex = 330; southIndex < 387; southIndex += 7) {
        const bounds = toViewportRequestBounds({
          westIndex,
          eastIndex: westIndex + 4,
          southIndex,
          northIndex: southIndex + 4,
        });

        expect(() => validateBoundingBox(bounds)).not.toThrow();
      }
    }
  });

  it('최소 줌보다 작으면 null', () => {
    const bounds = { south: 37.62, west: 126.95, north: 37.71, east: 127.03 };

    expect(computeViewportCellWindow(bounds, VIEWPORT_TRAIL_MIN_ZOOM - 0.01)).toBeNull();
    expect(computeViewportCellWindow(bounds, VIEWPORT_TRAIL_MIN_ZOOM)).not.toBeNull();
  });

  it('화면 중심이 국내 타일 범위 밖이면 null (서경·국외 포함)', () => {
    expect(computeViewportCellWindow({ south: 35.6, west: 138.6, north: 35.7, east: 138.8 }, 12)).toBeNull();
    expect(computeViewportCellWindow({ south: 37.7, west: -122.5, north: 37.8, east: -122.4 }, 12)).toBeNull();
    // 경계 일부가 범위 밖이어도 중심이 안이면 받는다
    expect(computeViewportCellWindow({ south: 37.3, west: 124.45, north: 37.4, east: 124.6 }, 12)).not.toBeNull();
  });

  it('잘못된 경계(뒤집힘·NaN)는 null', () => {
    expect(computeViewportCellWindow({ south: 37.7, west: 127, north: 37.6, east: 127.1 }, 12)).toBeNull();
    expect(computeViewportCellWindow({ south: Number.NaN, west: 127, north: 37.6, east: 127.1 }, 12)).toBeNull();
  });
});

describe('실제 화면 칸 범위 (보호·산 선택 유지용)', () => {
  it('줌·국내 범위와 무관하게 화면 경계를 격자에 맞춰 넓히고 5칸으로 자르지 않는다', () => {
    expect(computeScreenCellWindow({ south: 36.0, west: 127.0, north: 37.46, east: 128.66 })).toEqual({
      westIndex: 1270,
      eastIndex: 1286,
      southIndex: 360,
      northIndex: 374,
    });
    expect(computeScreenCellWindow({ south: 35.61, west: 138.62, north: 35.65, east: 138.75 })).toEqual({
      westIndex: 1386,
      eastIndex: 1387,
      southIndex: 356,
      northIndex: 356,
    });
  });

  it('잘못된 경계는 null', () => {
    expect(computeScreenCellWindow({ south: 37.7, west: 127, north: 37.6, east: 127.1 })).toBeNull();
    expect(computeScreenCellWindow({ south: Number.NaN, west: 127, north: 37.6, east: 127.1 })).toBeNull();
  });

  it('칸 키가 범위 안인지', () => {
    const cellWindow = { westIndex: 1269, eastIndex: 1270, southIndex: 376, northIndex: 377 };

    expect(isCellKeyInWindow('1269_377', cellWindow)).toBe(true);
    expect(isCellKeyInWindow('1271_377', cellWindow)).toBe(false);
    expect(isCellKeyInWindow('1270_375', cellWindow)).toBe(false);
    expect(isCellKeyInWindow('잘못된키', cellWindow)).toBe(false);
  });
});

describe('요청 상자 중심의 국내 범위 판정 (TrailTileService 라우팅과 같은 기준)', () => {
  it('요청 상자 중심이 범위 안이면 true', () => {
    expect(isRequestInsideTrailTileCoverage({ westIndex: 1269, eastIndex: 1270, southIndex: 376, northIndex: 377 })).toBe(
      true,
    );
  });

  it('화면 중심은 범위 안이어도 받지 않은 칸 상자의 중심이 범위 밖이면 false', () => {
    // 서쪽 끝 124.5° 밖 (124.2–124.4°)
    expect(isRequestInsideTrailTileCoverage({ westIndex: 1242, eastIndex: 1243, southIndex: 373, northIndex: 373 })).toBe(
      false,
    );
  });
});

describe('이미 받은 칸으로 덮이는지', () => {
  const cellWindow = { westIndex: 1269, eastIndex: 1271, southIndex: 376, northIndex: 377 };

  it('모두 받았으면 null', () => {
    expect(findMissingCellWindow(cellWindow, () => true)).toBeNull();
  });

  it('받지 않은 칸만 덮는 가장 작은 범위', () => {
    const loaded = new Set(['1269_376', '1269_377', '1270_376']);

    expect(findMissingCellWindow(cellWindow, (key) => loaded.has(key))).toEqual({
      westIndex: 1270,
      eastIndex: 1271,
      southIndex: 376,
      northIndex: 377,
    });
  });

  it('하나도 없으면 전체', () => {
    expect(findMissingCellWindow(cellWindow, () => false)).toEqual(cellWindow);
  });
});

describe('퇴출 대상 칸', () => {
  const lastSeen = new Map([
    ['a', 5],
    ['b', 1],
    ['c', 3],
    ['d', 2],
    ['e', 4],
  ]);

  it('한도 안이면 버리지 않는다', () => {
    expect(selectCellsToEvict(lastSeen, new Set(), 5)).toEqual([]);
  });

  it('넘은 만큼 오래된 순으로 버린다', () => {
    expect(selectCellsToEvict(lastSeen, new Set(), 3)).toEqual(['b', 'd']);
  });

  it('보호 칸은 오래됐어도 남긴다', () => {
    expect(selectCellsToEvict(lastSeen, new Set(['b']), 3)).toEqual(['d', 'c']);
  });

  it('보호 칸만 남으면 한도를 넘어도 더 버리지 않는다', () => {
    expect(selectCellsToEvict(lastSeen, new Set(['a', 'b', 'c', 'd']), 2)).toEqual(['e']);
  });

  it('좌표가 지나는 칸 키', () => {
    expect(
      listPointCellKeys([
        { lng: 127.05, lat: 37.65 },
        { lng: 127.06, lat: 37.66 },
        { lng: 127.15, lat: 37.65 },
      ]),
    ).toEqual(new Set(['1270_376', '1271_376']));
  });
});

describe('네트워크 합치기', () => {
  it('id로 중복 제거하고 먼저 들어온 것을 유지하며 순서를 지킨다', () => {
    const first = createTrail('way/1', [[127, 37.6]]);
    const duplicate = { ...createTrail('way/1', [[128, 37.6]]), name: '나중' };
    const merged = mergeTrailContents([
      { trails: [first, createTrail('way/2', [[127, 37.6]])], pois: [createPoi('node/1', 127, 37.6)] },
      { trails: [duplicate, createTrail('way/3', [[127, 37.6]])], pois: [createPoi('node/1', 128, 37), createPoi('node/2', 127, 37)] },
    ]);

    expect(merged.trails.map((trail) => trail.id)).toEqual(['way/1', 'way/2', 'way/3']);
    expect(merged.trails[0]).toBe(first);
    expect(merged.pois.map((poi) => poi.id)).toEqual(['node/1', 'node/2']);
    expect(merged.pois[0]?.point.lng).toBe(127);
  });

  it('남은 칸에 걸치는 등산로·칸 안 POI만 남긴다', () => {
    const content = {
      trails: [
        createTrail('way/in', [[127.05, 37.65]]),
        createTrail('way/cross', [
          [126.95, 37.65],
          [127.05, 37.65],
        ]),
        createTrail('way/out', [[127.25, 37.65]]),
      ],
      pois: [createPoi('node/in', 127.05, 37.65), createPoi('node/out', 127.25, 37.65)],
    };
    const kept = filterContentByCells(content, new Set(['1270_376']));

    expect(kept.trails.map((trail) => trail.id)).toEqual(['way/in', 'way/cross']);
    expect(kept.pois.map((poi) => poi.id)).toEqual(['node/in']);
  });

  it('덮는 경계 상자: 칸과 기준 영역을 합친다', () => {
    const bounds = computeCoveredBounds(['1270_376', '1271_377'], { south: 37.5, west: 127.05, north: 37.6, east: 127.1 });

    expect(bounds!.south).toBeCloseTo(37.5);
    expect(bounds!.west).toBeCloseTo(127.0);
    expect(bounds!.north).toBeCloseTo(37.8);
    expect(bounds!.east).toBeCloseTo(127.2);
    expect(computeCoveredBounds([], null)).toBeNull();
  });
});
