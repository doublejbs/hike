import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Rgb } from '@shared/util/Color';
import type { TreeForm } from '@renderer/model/TreeForm';
import type { TreeSpecies } from '@renderer/model/TreeSpecies';
import type { TreeSpriteCatalog } from './TreeSpriteCatalog';
import { TREE_SPECIES_LIST } from './TreeSpriteCatalog';
import {
  DEGREES_PER_RADIAN,
  FULL_TURN_DEGREES,
  HALF_TURN_DEGREES,
  computeSpriteTint,
  describeTreeSprite,
} from './TreeSpriteMath';

/*
 * 나무 스프라이트 인스턴스 만들기와 GPU 버퍼 패킹 (메르카토르 원점·로컬 미터 좌표). React·지도·three 의존 없음.
 */

/** MapLibre(src/geo/mercator_coordinate.ts)와 같은 지구 반지름 (m) */
const EARTH_RADIUS = 6371008.8;
const EARTH_CIRCUMFERENCE = 2 * Math.PI * EARTH_RADIUS;

/** 인스턴스 버퍼 한 그루 크기 */
export const PLACEMENT_STRIDE = 4;
export const APPEARANCE_STRIDE = 4;

/** MapLibre mercatorXfromLng와 같은 식 (0–1) */
export const toMercatorX = (lng: number): number => (HALF_TURN_DEGREES + lng) / FULL_TURN_DEGREES;

/** MapLibre mercatorYfromLat와 같은 식 (0 북쪽 끝 – 1 남쪽 끝) */
export const toMercatorY = (lat: number): number =>
  (HALF_TURN_DEGREES -
    DEGREES_PER_RADIAN * Math.log(Math.tan(Math.PI / 4 + lat / (DEGREES_PER_RADIAN * 2)))) /
  FULL_TURN_DEGREES;

/** 위도 lat에서 1 m의 메르카토르 단위 (MapLibre meterInMercatorCoordinateUnits·mercatorZfromAltitude(1, lat)) */
export const computeMercatorUnitsPerMeter = (lat: number): number =>
  1 / (EARTH_CIRCUMFERENCE * Math.cos(lat / DEGREES_PER_RADIAN));

/** 인스턴스 좌표의 기준점. 셰이더 행렬이 이 점을 원점으로 미터 단위 좌표를 메르카토르로 되돌린다 */
export interface TreeSpriteOrigin {
  mercatorX: number;
  mercatorY: number;
  /** 원점 위도의 1 m 메르카토르 단위. 로컬 좌표 1 = 이 메르카토르 길이 */
  unitsPerMeter: number;
}

export const createSpriteOrigin = (point: GeoPoint): TreeSpriteOrigin => ({
  mercatorX: toMercatorX(point.lng),
  mercatorY: toMercatorY(point.lat),
  unitsPerMeter: computeMercatorUnitsPerMeter(point.lat),
});

/**
 * 원점 기준 동·북 거리 (원점 위도의 미터). 메르카토르 차이를 상수로 나누므로 셰이더 행렬로
 * 정확히 같은 메르카토르 위치로 되돌아간다(위도에 따른 축척 차이로 위치가 밀리지 않는다).
 */
export const toLocalMeters = (
  point: GeoPoint,
  origin: TreeSpriteOrigin,
): { east: number; north: number } => ({
  east: (toMercatorX(point.lng) - origin.mercatorX) / origin.unitsPerMeter,
  north: -(toMercatorY(point.lat) - origin.mercatorY) / origin.unitsPerMeter,
});

/** 스프라이트로 그릴 나무 한 그루 */
export interface TreeSpriteInstance {
  point: GeoPoint;
  /** 지형 고도 (m, 과장 배율 미적용) */
  elevation: number;
  species: TreeSpecies;
  height: number;
  rotationRad: number;
  /** 위성영상 샘플 색 (sRGB 0–255) */
  color: Rgb;
}

/** 스프라이트 인스턴스의 재료가 되는 심은 나무 (TreeBuilder PlantedTree와 같은 모양) */
export interface SpriteTreeSource {
  point: GeoPoint;
  color: Rgb;
  /** 좌표 해시 인덱스 */
  index: number;
  shape: { form: TreeForm; height: number };
}

export interface TreeSpriteInstanceResult {
  instances: TreeSpriteInstance[];
  /** 고도를 구하지 못해 뺀 나무 수 */
  excludedCount: number;
}

/**
 * 심은 나무 + 지점별 고도 → 스프라이트 인스턴스. 고도가 없는 나무(null·NaN·배열 밖)는 빼고 나머지는 유지한다
 * (이웃 값으로 채우면 나무가 뜨거나 묻힌다).
 */
export const buildTreeSpriteInstances = (
  trees: SpriteTreeSource[],
  elevations: ReadonlyArray<number | null>,
  seed: number,
): TreeSpriteInstanceResult => {
  const instances: TreeSpriteInstance[] = [];

  trees.forEach((tree, k) => {
    const elevation = elevations[k];

    if (typeof elevation !== 'number' || !Number.isFinite(elevation)) {
      return;
    }

    instances.push({
      point: tree.point,
      elevation,
      color: tree.color,
      ...describeTreeSprite(seed, tree.index, tree.shape.form, tree.shape.height),
    });
  });

  return { instances, excludedCount: trees.length - instances.length };
};

/** 수종 하나의 인스턴스 버퍼 */
export interface TreeSpriteSpeciesBuffer {
  count: number;
  /** [동(m), 북(m), 고도(m), 높이(m)] × count */
  placement: Float32Array;
  /** [틴트 r, g, b, 회전(라디안)] × count */
  appearance: Float32Array;
}

export interface TreeSpriteBatch {
  origin: TreeSpriteOrigin;
  buffers: Record<TreeSpecies, TreeSpriteSpeciesBuffer>;
  treeCount: number;
}

/** 묶음 범위(경위도) 중심 — 로컬 오프셋을 작게 해 float32 정밀도를 지킨다 */
const computeBoundsCenter = (instances: TreeSpriteInstance[]): GeoPoint => {
  if (instances.length === 0) {
    return { lng: 0, lat: 0 };
  }

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  instances.forEach(({ point }) => {
    minLng = Math.min(minLng, point.lng);
    maxLng = Math.max(maxLng, point.lng);
    minLat = Math.min(minLat, point.lat);
    maxLat = Math.max(maxLat, point.lat);
  });

  return { lng: (minLng + maxLng) / 2, lat: (minLat + maxLat) / 2 };
};

/** 나무 목록 → 수종별 인스턴스 버퍼 (생성 시 한 번. 렌더 중에는 다시 만들지 않는다) */
export const packTreeSpriteBatch = (
  instances: TreeSpriteInstance[],
  catalog: TreeSpriteCatalog,
): TreeSpriteBatch => {
  const origin = createSpriteOrigin(computeBoundsCenter(instances));
  const counts = new Map<TreeSpecies, number>();

  instances.forEach(({ species }) => {
    counts.set(species, (counts.get(species) ?? 0) + 1);
  });

  const buffers = Object.fromEntries(
    TREE_SPECIES_LIST.map((species): [TreeSpecies, TreeSpriteSpeciesBuffer] => {
      const count = counts.get(species) ?? 0;

      return [
        species,
        {
          count: 0,
          placement: new Float32Array(count * PLACEMENT_STRIDE),
          appearance: new Float32Array(count * APPEARANCE_STRIDE),
        },
      ];
    }),
  ) as Record<TreeSpecies, TreeSpriteSpeciesBuffer>;

  instances.forEach((instance) => {
    const buffer = buffers[instance.species];
    const local = toLocalMeters(instance.point, origin);
    const tint = computeSpriteTint(instance.color, catalog[instance.species].leafColor);
    const placementOffset = buffer.count * PLACEMENT_STRIDE;
    const appearanceOffset = buffer.count * APPEARANCE_STRIDE;

    buffer.placement.set([local.east, local.north, instance.elevation, instance.height], placementOffset);
    buffer.appearance.set([tint[0], tint[1], tint[2], instance.rotationRad], appearanceOffset);
    buffer.count += 1;
  });

  return { origin, buffers, treeCount: instances.length };
};
