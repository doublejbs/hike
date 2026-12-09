import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OFFLINE_PACK_TILE_OPTIONS,
  OFFLINE_PACK_BASE_MAX_ZOOM,
  OFFLINE_PACK_BUFFER_METERS,
  OFFLINE_PACK_DEM_MAX_ZOOM,
  OFFLINE_PACK_MAX_TILES,
  OFFLINE_PACK_MIN_ZOOM,
  collectZoomTiles,
  densifyPath,
  lngLatToTile,
  planOfflinePackTiles,
  toTileKey,
} from '@mobile/util/OfflinePackTiles';
import { createPackPlan } from './OfflinePackFakes';

const SUMMIT = { lng: 126.979, lat: 37.655 };

describe('오프라인 팩 타일 범위 (F32 — OfflinePackTiles)', () => {
  it('기본값: 버퍼 2 km, 줌 10–14(벡터)·10–12(DEM), 팩 하나 2,000장', () => {
    expect(OFFLINE_PACK_BUFFER_METERS).toBe(2_000);
    expect(OFFLINE_PACK_MIN_ZOOM).toBe(10);
    expect(OFFLINE_PACK_BASE_MAX_ZOOM).toBe(14);
    expect(OFFLINE_PACK_DEM_MAX_ZOOM).toBe(12);
    expect(OFFLINE_PACK_MAX_TILES).toBe(2_000);
  });

  it('웹 메르카토르 타일 좌표 (서울 줌 10, 가장자리 자르기)', () => {
    expect(lngLatToTile(126.978, 37.5665, 10)).toEqual({ x: 873, y: 396 });
    expect(lngLatToTile(0, 0, 0)).toEqual({ x: 0, y: 0 });
    // 경도 180·위도 90은 범위 끝 타일로 자른다
    expect(lngLatToTile(180, 0, 1)).toEqual({ x: 1, y: 1 });
    expect(lngLatToTile(-180, 90, 3)).toEqual({ x: 0, y: 0 });
  });

  it('점 하나의 ±2 km 상자: 줌이 클수록 덮는 타일이 늘고, 점이 든 타일을 포함한다', () => {
    const counts = [10, 11, 12, 13, 14].map((z) => collectZoomTiles([SUMMIT], z, 2_000).length);

    expect(counts).toEqual([1, 1, 2, 4, 9]);

    const z14 = collectZoomTiles([SUMMIT], 14, 2_000);
    const own = lngLatToTile(SUMMIT.lng, SUMMIT.lat, 14);

    expect(z14.map(toTileKey)).toContain(`14/${own.x}/${own.y}`);
  });

  it('겹치는 점의 타일은 한 번만 (합집합)', () => {
    const once = collectZoomTiles([SUMMIT], 14, 2_000);
    const twice = collectZoomTiles(
      [SUMMIT, SUMMIT, { lng: SUMMIT.lng + 0.0001, lat: SUMMIT.lat }],
      14,
      2_000,
    );

    expect(twice).toEqual(once);
    expect(new Set(twice.map(toTileKey)).size).toBe(twice.length);
  });

  it('점 사이가 멀면 사이를 채워 빈틈이 없게 한다', () => {
    const start = { lng: 127.0, lat: 37.5 };
    const end = { lng: 127.3, lat: 37.5 };
    const dense = densifyPath([start, end], 1_000);
    const middle = lngLatToTile(127.15, 37.5, 14);
    const plan = planOfflinePackTiles([{ ...start }, { ...end }]);

    expect(dense.length).toBeGreaterThan(20);
    expect(dense[0]).toEqual(start);
    expect(dense.at(-1)).toEqual(end);
    expect(plan.baseTiles.map(toTileKey)).toContain(`14/${middle.x}/${middle.y}`);
  });

  it('계획 경로: 벡터 10–14, DEM 10–12, 합계는 두 목록의 합', () => {
    const plan = planOfflinePackTiles(createPackPlan().path);

    expect(plan.baseMaxZoom).toBe(14);
    expect(plan.demMaxZoom).toBe(12);
    expect(new Set(plan.baseTiles.map((tile) => tile.z))).toEqual(new Set([10, 11, 12, 13, 14]));
    expect(new Set(plan.demTiles.map((tile) => tile.z))).toEqual(new Set([10, 11, 12]));
    expect(plan.tileCount).toBe(plan.baseTiles.length + plan.demTiles.length);
    expect(plan.isOverLimit).toBe(false);
  });

  it('상한을 넘으면 최대 줌을 14 → 13 → … 로 낮춘다 (DEM도 그 줌을 넘지 않는다)', () => {
    const path = createPackPlan().path;
    const full = planOfflinePackTiles(path);
    const limited = planOfflinePackTiles(path, {
      ...DEFAULT_OFFLINE_PACK_TILE_OPTIONS,
      maxTiles: full.tileCount - 1,
    });

    expect(limited.baseMaxZoom).toBe(13);
    expect(limited.tileCount).toBeLessThan(full.tileCount);
    expect(limited.baseTiles.every((tile) => tile.z <= 13)).toBe(true);

    const tiny = planOfflinePackTiles(path, { ...DEFAULT_OFFLINE_PACK_TILE_OPTIONS, maxTiles: 6 });

    expect(tiny.baseMaxZoom).toBeLessThanOrEqual(11);
    expect(tiny.demMaxZoom).toBeLessThanOrEqual(tiny.baseMaxZoom);
    expect(tiny.tileCount).toBeLessThanOrEqual(6);
  });

  it('최소 줌까지 낮춰도 넘으면 isOverLimit', () => {
    const plan = planOfflinePackTiles(createPackPlan().path, {
      ...DEFAULT_OFFLINE_PACK_TILE_OPTIONS,
      maxTiles: 1,
    });

    expect(plan.baseMaxZoom).toBe(10);
    expect(plan.isOverLimit).toBe(true);
  });

  it('빈 경로·잘못된 좌표만 있으면 받을 타일이 없다', () => {
    expect(planOfflinePackTiles([]).tileCount).toBe(0);
    expect(
      planOfflinePackTiles([
        { lng: Number.NaN, lat: 37 },
        { lng: 200, lat: 37 },
        { lng: 127, lat: -95 },
      ]),
    ).toMatchObject({ baseTiles: [], demTiles: [], tileCount: 0, isOverLimit: false });
  });

  it('잘못된 좌표는 빼고 나머지로 계산한다', () => {
    const valid = planOfflinePackTiles([{ ...SUMMIT }]);
    const mixed = planOfflinePackTiles([{ lng: Number.POSITIVE_INFINITY, lat: 0 }, { ...SUMMIT }]);

    expect(mixed.tileCount).toBe(valid.tileCount);
  });
});
