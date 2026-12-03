import { describe, expect, it } from 'vitest';
import treeSpritesJson from '@renderer/assets/trees/TreeSprites.json';
import { TreeForm } from '@renderer/model/TreeForm';
import { TreeSpecies } from '@renderer/model/TreeSpecies';
import type { SpriteTreeSource, TreeSpriteInstance } from '@renderer/util/TreeSpriteBatch';
import {
  APPEARANCE_STRIDE,
  PLACEMENT_STRIDE,
  buildTreeSpriteInstances,
  computeMercatorUnitsPerMeter,
  createSpriteOrigin,
  packTreeSpriteBatch,
  toLocalMeters,
  toMercatorX,
  toMercatorY,
} from '@renderer/util/TreeSpriteBatch';
import type { TreeSpriteCatalog } from '@renderer/util/TreeSpriteCatalog';
import { parseTreeSpriteCatalog } from '@renderer/util/TreeSpriteCatalog';
import { describeTreeSprite } from '@renderer/util/TreeSpriteMath';

const METERS_PER_DEGREE_LAT = 111_195;

const requireCatalog = (): TreeSpriteCatalog => {
  const catalog = parseTreeSpriteCatalog(treeSpritesJson);

  if (!catalog) {
    throw new Error('TreeSprites.json을 읽지 못했습니다.');
  }

  return catalog;
};

const createTree = (index: number, form: TreeForm = TreeForm.CONIFER): SpriteTreeSource => ({
  point: { lng: 127 + index * 0.0001, lat: 37 },
  color: [60, 70, 40],
  index,
  shape: { form, height: 9 },
});

describe('TreeSpriteBatch — 좌표', () => {
  it('메르카토르 변환은 MapLibre와 같은 정의다', () => {
    expect(toMercatorX(-180)).toBe(0);
    expect(toMercatorX(0)).toBe(0.5);
    expect(toMercatorY(0)).toBeCloseTo(0.5);
    expect(toMercatorY(60)).toBeLessThan(0.5);
    // 적도 1 m = 1 / 지구 둘레
    expect(computeMercatorUnitsPerMeter(0)).toBeCloseTo(1 / (2 * Math.PI * 6371008.8), 15);
    expect(computeMercatorUnitsPerMeter(60)).toBeCloseTo(2 * computeMercatorUnitsPerMeter(0), 15);
  });

  it('원점 기준 동·북 거리(m)를 구한다', () => {
    const origin = createSpriteOrigin({ lng: 127, lat: 37 });
    const north = toLocalMeters({ lng: 127, lat: 37 + 1000 / METERS_PER_DEGREE_LAT }, origin);
    const east = toLocalMeters(
      { lng: 127 + 1000 / (METERS_PER_DEGREE_LAT * Math.cos((37 * Math.PI) / 180)), lat: 37 },
      origin,
    );

    expect(north.east).toBeCloseTo(0);
    expect(north.north).toBeCloseTo(1000, -1);
    expect(east.east).toBeCloseTo(1000, -1);
    expect(east.north).toBeCloseTo(0);
  });
});

describe('TreeSpriteBatch — 고도 누락 나무 제외', () => {
  it('고도가 모두 있으면 모든 나무를 같은 순서로 만들고 제외 0', () => {
    const trees = [createTree(1), createTree(2, TreeForm.BROADLEAF), createTree(3)];
    const { instances, excludedCount } = buildTreeSpriteInstances(trees, [800, 810, 820], 7);

    expect(excludedCount).toBe(0);
    expect(instances.map((instance) => instance.elevation)).toEqual([800, 810, 820]);
    expect(instances[1]).toEqual({
      point: trees[1]!.point,
      elevation: 810,
      color: trees[1]!.color,
      ...describeTreeSprite(7, 2, TreeForm.BROADLEAF, 9),
    });
  });

  it('고도가 없는(null·NaN·배열 밖) 나무만 빼고 나머지는 유지한다', () => {
    const trees = [createTree(1), createTree(2), createTree(3), createTree(4)];
    const { instances, excludedCount } = buildTreeSpriteInstances(trees, [800, null, Number.NaN], 7);

    expect(excludedCount).toBe(3);
    expect(instances).toHaveLength(1);
    expect(instances[0]!.point).toEqual(trees[0]!.point);
    expect(instances[0]!.elevation).toBe(800);
  });

  it('전부 누락이면 인스턴스가 비고 제외 수는 전체 그루 수', () => {
    const trees = [createTree(1), createTree(2)];
    const { instances, excludedCount } = buildTreeSpriteInstances(trees, [null, null], 7);

    expect(instances).toEqual([]);
    expect(excludedCount).toBe(2);
    expect(buildTreeSpriteInstances([], [], 7)).toEqual({ instances: [], excludedCount: 0 });
  });
});

describe('TreeSpriteBatch — 인스턴스 버퍼', () => {
  it('수종별로 위치·고도·높이·틴트·회전을 Float32Array에 채운다', () => {
    const catalog = requireCatalog();
    const instances: TreeSpriteInstance[] = [
      {
        point: { lng: 127, lat: 37 },
        elevation: 812.5,
        species: TreeSpecies.FIR,
        height: 9,
        rotationRad: 1,
        color: [69, 80, 44],
      },
      {
        point: { lng: 127.001, lat: 37 },
        elevation: 820,
        species: TreeSpecies.BROADLEAF,
        height: 7,
        rotationRad: 2,
        color: [65, 70, 33],
      },
      {
        point: { lng: 127, lat: 37.001 },
        elevation: 830,
        species: TreeSpecies.FIR,
        height: 12,
        rotationRad: 3,
        color: [30, 40, 20],
      },
    ];
    const batch = packTreeSpriteBatch(instances, catalog);
    const fir = batch.buffers[TreeSpecies.FIR];
    const broadleaf = batch.buffers[TreeSpecies.BROADLEAF];

    expect(batch.treeCount).toBe(3);
    expect(fir.count).toBe(2);
    expect(broadleaf.count).toBe(1);
    expect(batch.buffers[TreeSpecies.PINE].count).toBe(0);
    expect(fir.placement).toBeInstanceOf(Float32Array);
    expect(fir.placement.length).toBe(2 * PLACEMENT_STRIDE);
    expect(fir.appearance.length).toBe(2 * APPEARANCE_STRIDE);
    // 고도는 과장 배율 없이 원 고도(m)로 저장 (셰이더가 uniform으로 곱한다)
    expect(fir.placement[2]).toBeCloseTo(812.5);
    expect(fir.placement[3]).toBe(9);
    expect(fir.placement[PLACEMENT_STRIDE + 2]).toBeCloseTo(830);
    expect(fir.placement[PLACEMENT_STRIDE + 3]).toBe(12);
    // 원점은 묶음 범위 중심이라 오프셋이 작다 (float32 정밀도)
    expect(Math.abs(fir.placement[0]!)).toBeLessThan(100);
    expect(fir.placement[PLACEMENT_STRIDE + 1]! - fir.placement[1]!).toBeCloseTo(111, -1);
    // 잎색과 같은 위성영상 색이면 틴트 1
    expect(Array.from(broadleaf.appearance.slice(0, 3))).toEqual([1, 1, 1]);
    expect(broadleaf.appearance[3]).toBeCloseTo(2);
    expect(fir.appearance[APPEARANCE_STRIDE]!).toBeLessThan(1);

    const empty = packTreeSpriteBatch([], catalog);

    expect(empty.treeCount).toBe(0);
    expect(empty.buffers[TreeSpecies.FIR].placement.length).toBe(0);
  });
});
