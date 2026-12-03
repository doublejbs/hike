import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { keepLowestRanks } from '@shared/domain/scene/TreeScatter';
import { buildTreeCollection } from '@renderer/service/TreeBuilder';
import type { TreeFeature } from '@renderer/util/TreeAppearance';
import { MAX_FEATURES_PER_TREE, MAX_TREES, MAX_TREE_FEATURES } from '@renderer/util/TreeAppearance';

/** 위성영상 대신 모든 지점을 식생색으로 돌려주는 가짜 샘플러 (node 환경엔 fetch 타일·OffscreenCanvas가 없다) */
const sampler = vi.hoisted(() => ({ missingCount: 0, loadCalls: 0 }));

vi.mock('@renderer/service/ImagerySampler', () => ({
  imagerySampler: {
    loadTiles: async (keys: unknown[], zoom: number) => {
      sampler.loadCalls += 1;

      return {
        zoom,
        missingCount: Math.min(sampler.missingCount, keys.length - 1),
        sampleColor: () => [58, 84, 46],
      };
    },
  },
}));

const METERS_PER_DEGREE = 111_195;

/** 20 m 간격으로 굽이치는 길이 count × 20 m 경로 */
const buildWindingPath = (count: number): GeoPoint[] => {
  const points: GeoPoint[] = [];
  let lng = 127.9;
  let lat = 37.6;
  let heading = 0;

  for (let k = 0; k < count; k += 1) {
    points.push({ lng, lat });
    heading += Math.sin(k / 9) * 0.35 + Math.sin(k / 53) * 0.2;
    lat += (20 * Math.cos(heading)) / METERS_PER_DEGREE;
    lng += (20 * Math.sin(heading)) / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180));
  }

  return points;
};

describe('TreeBuilder', () => {
  beforeEach(() => {
    sampler.missingCount = 0;
    sampler.loadCalls = 0;
  });

  it('긴 경로(30 km)에서 실제 출력이 나무 수·피처 수 예산을 넘지 않는다', async () => {
    const result = await buildTreeCollection(buildWindingPath(1500), new AbortController().signal);
    const { features } = result.collection;

    expect(result.treeCount).toBe(MAX_TREES);
    expect(features.length).toBeLessThanOrEqual(MAX_TREE_FEATURES);
    expect(features.length).toBeLessThanOrEqual(result.treeCount * MAX_FEATURES_PER_TREE);
    expect(features.length).toBeGreaterThan(result.treeCount * 2);
    expect(result.missingTiles).toBe(0);
    // 스프라이트 입력: 도형 피처와 같은 나무들 (그루 수 일치, 위성영상 샘플 색 보존)
    expect(result.trees.length).toBe(result.treeCount);
    expect(result.trees[0]?.color).toEqual([58, 84, 46]);
  });

  it('같은 경로면 같은 결과다', async () => {
    const path = buildWindingPath(200);
    const first = await buildTreeCollection(path, new AbortController().signal);
    const second = await buildTreeCollection(path, new AbortController().signal);

    expect(second.collection).toEqual(first.collection);
  });

  it('경로를 조금 바꿔도(끝에 한 구간 추가) 겹치는 곳의 나무 위치는 그대로다', async () => {
    const path = buildWindingPath(150);
    const extended = buildWindingPath(160);
    const toKey = (feature: TreeFeature): string => JSON.stringify(feature.geometry.coordinates[0]);
    const before = await buildTreeCollection(path, new AbortController().signal);
    const after = await buildTreeCollection(extended, new AbortController().signal);
    const afterKeys = new Set(after.collection.features.map(toKey));
    const kept = before.collection.features.filter((feature) => afterKeys.has(toKey(feature)));

    expect(kept.length).toBeGreaterThan(before.collection.features.length * 0.95);
  });

  it('불러오지 못한 타일 수를 알려 준다', async () => {
    sampler.missingCount = 1;

    const result = await buildTreeCollection(buildWindingPath(400), new AbortController().signal);

    expect(result.missingTiles).toBeGreaterThanOrEqual(1);
    expect(result.totalTiles).toBeGreaterThan(result.missingTiles);
  });

  it('취소되면 AbortError로 멈춘다', async () => {
    const controller = new AbortController();
    const promise = buildTreeCollection(buildWindingPath(1500), controller.signal);

    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('keepLowestRanks', () => {
  it('순위가 작은 것만 상한만큼 남기고 입력 순서를 유지한다', () => {
    const items = [0.9, 0.1, 0.5, 0.3, 0.7].map((rank, index) => ({ point: { lng: index, lat: 0 }, rank }));

    expect(keepLowestRanks(items, 3).map((item) => item.rank)).toEqual([0.1, 0.5, 0.3]);
    expect(keepLowestRanks(items, 10)).toBe(items);
    expect(keepLowestRanks(items, 0)).toEqual([]);
  });

  it('같은 순위는 앞의 것부터 남는다', () => {
    const items = [0.2, 0.2, 0.2, 0.1].map((rank, index) => ({ point: { lng: index, lat: 0 }, rank }));

    expect(keepLowestRanks(items, 2).map((item) => item.point.lng)).toEqual([0, 3]);
  });
});
