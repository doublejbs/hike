import type { FeatureCollection, Polygon } from 'geojson';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { TreeCandidatePoint } from '@shared/domain/scene/TreeScatter';
import { isVegetationColor, keepLowestRanks, scatterTreeCandidates } from '@shared/domain/scene/TreeScatter';
import type { Rgb } from '@shared/util/Color';
import { mixHash32 } from '@shared/util/MathUtil';
import type { TreeFeature, TreeFeatureProperties, TreeShape } from '@renderer/util/TreeAppearance';
import { MAX_TREES, buildTreeFeatures, deriveTreeShape, hashUnit, shadeTreeColor } from '@renderer/util/TreeAppearance';
import { chooseSamplingZoom, collectTileKeys } from '@renderer/util/TileCover';
import { imagerySampler } from './ImagerySampler';

/** 경로 양쪽 회랑 폭 (m) */
const CORRIDOR_METERS = 250;
/** 후보 격자 간격 (m) — 수관 반지름(1.8–3.5 m)에 맞춘 숲 밀도 */
const SPACING_METERS = 9;
/** 등산로 위 여유 거리 (m) */
const CLEARANCE_METERS = 4;

/** 분포·모양 시드 (고정). 스프라이트 수종·회전 해시에도 같은 값을 쓴다 */
export const TREE_SEED = 20260921;

/** 식생 판정 전 후보 상한 — 식생이 아닌 곳이 빠진 뒤에도 MAX_TREES를 채울 수 있게 넉넉히 */
const MAX_CANDIDATES = MAX_TREES * 3;
/** 픽셀 샘플링 줌 후보 (큰 줌 우선) */
const SAMPLING_ZOOMS = [16, 15, 14, 13];
/** 한 번에 내려받는 위성영상 타일 상한 */
const MAX_SAMPLING_TILES = 64;
/** 색 변주 해시 구분값 */
const COLOR_SALT = 3;
/** 좌표 → 정수 해시용 배율 (약 1 m 해상도) */
const COORDINATE_SCALE = 1e5;
/** 이 개수만큼 처리할 때마다 메인 스레드를 양보하고 취소 여부를 본다 */
const CHUNK_SIZE = 2000;

/** 심은 나무 한 그루 (스프라이트 렌더링 입력) */
export interface PlantedTree {
  point: GeoPoint;
  /** 위성영상 샘플 색 (sRGB 0–255, 보정 전) */
  color: Rgb;
  shape: TreeShape;
  /** 좌표 해시 인덱스 (모양·수종·회전 해시의 입력) */
  index: number;
}

export interface TreeBuildResult {
  collection: FeatureCollection<Polygon, TreeFeatureProperties>;
  /** collection과 같은 나무들 (경로 진행 순서) */
  trees: PlantedTree[];
  treeCount: number;
  /** 불러오지 못했거나 상한(64장)으로 잘린 위성영상 타일 수 (그 영역에는 나무를 심지 않는다) */
  missingTiles: number;
  totalTiles: number;
}

interface VegetationPoint extends TreeCandidatePoint {
  color: Rgb;
}

/** 같은 지점의 나무는 경로가 바뀌어도 같은 모양·색이 되도록 좌표로 해시 인덱스를 만든다 */
const toPointIndex = (point: GeoPoint): number =>
  mixHash32(Math.round(point.lng * COORDINATE_SCALE), Math.round(point.lat * COORDINATE_SCALE));

const throwIfAborted = (signal: AbortSignal): void => {
  if (signal.aborted) {
    throw new DOMException('취소되었습니다.', 'AbortError');
  }
};

/** 메인 스레드를 잠시 양보해 UI가 멈추지 않게 하고, 그 사이 취소되었으면 AbortError로 멈춘다 */
const yieldToMain = async (signal: AbortSignal): Promise<void> => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  throwIfAborted(signal);
};

/** items를 CHUNK_SIZE개씩 처리하고 묶음 사이마다 양보한다 */
const processInChunks = async <T>(items: T[], signal: AbortSignal, handleItem: (item: T) => void): Promise<void> => {
  for (let start = 0; start < items.length; start += CHUNK_SIZE) {
    const end = Math.min(items.length, start + CHUNK_SIZE);

    for (let k = start; k < end; k += 1) {
      handleItem(items[k]!);
    }

    await yieldToMain(signal);
  }
};

/**
 * 경로 회랑에 시드 고정 분포 → 위성영상 픽셀 샘플링 → 식생 판정 → 줄기·수관 단 입체 GeoJSON (최대 MAX_TREES그루, 피처는 그루당 최대 MAX_FEATURES_PER_TREE개).
 * 불러오지 못한 타일 영역은 식생 여부를 알 수 없으므로 심지 않는다(암반·시설 위에 나무가 서는 것을 피한다).
 * 샘플링·피처 생성은 묶음 단위로 나눠 메인 스레드를 양보하고, 양보할 때마다 취소를 확인한다.
 * signal이 취소되면 AbortError로 reject.
 */
export const buildTreeCollection = async (path: GeoPoint[], signal: AbortSignal): Promise<TreeBuildResult> => {
  const candidates = scatterTreeCandidates({
    path,
    corridorMeters: CORRIDOR_METERS,
    spacingMeters: SPACING_METERS,
    clearanceMeters: CLEARANCE_METERS,
    seed: TREE_SEED,
    maxCount: MAX_CANDIDATES,
  });

  await yieldToMain(signal);

  const points = candidates.map((candidate) => candidate.point);
  const zoom = chooseSamplingZoom(points, SAMPLING_ZOOMS, MAX_SAMPLING_TILES);
  const allKeys = collectTileKeys(points, zoom);
  const keys = allKeys.slice(0, MAX_SAMPLING_TILES);
  const tiles = await imagerySampler.loadTiles(keys, zoom, signal);

  if (keys.length > 0 && tiles.missingCount === keys.length) {
    throw new Error('위성영상 타일을 불러오지 못해 나무를 만들 수 없습니다.');
  }

  const vegetation: VegetationPoint[] = [];

  await processInChunks(candidates, signal, (candidate) => {
    const color = tiles.sampleColor(candidate.point);

    if (color && isVegetationColor(color[0], color[1], color[2])) {
      vegetation.push({ ...candidate, color });
    }
  });

  // 순위가 작은 것부터 남겨 경로가 조금 바뀌어도 같은 나무가 남게 한다 (경로 진행 순서는 유지)
  const planted = keepLowestRanks(vegetation, MAX_TREES);
  const features: TreeFeature[] = [];
  const trees: PlantedTree[] = [];

  await processInChunks(planted, signal, ({ point, color }) => {
    const index = toPointIndex(point);
    const shape = deriveTreeShape(TREE_SEED, index);

    trees.push({ point, color, shape, index });
    features.push(
      ...buildTreeFeatures(
        point,
        shape,
        shadeTreeColor(color[0], color[1], color[2], hashUnit(TREE_SEED, index, COLOR_SALT)),
      ),
    );
  });

  return {
    collection: { type: 'FeatureCollection', features },
    trees,
    treeCount: planted.length,
    missingTiles: tiles.missingCount + (allKeys.length - keys.length),
    totalTiles: allKeys.length,
  };
};
