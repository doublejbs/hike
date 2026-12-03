import type { Feature, Polygon } from 'geojson';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { buildTreeRing } from '@shared/domain/scene/TreeScatter';
import type { Rgb } from '@shared/util/Color';
import { clampChannel, parseHexColor } from '@shared/util/Color';
import { hashToUnit } from '@shared/util/MathUtil';
import { TreeForm } from '@renderer/model/TreeForm';
import { TreePart } from '@renderer/model/TreePart';

export const MIN_TREE_HEIGHT = 6;
export const MAX_TREE_HEIGHT = 14;
export const MIN_CROWN_RADIUS = 1.8;
export const MAX_CROWN_RADIUS = 3.5;
/** 수관 단 밑면 다각형 변 수 */
const CROWN_SIDES = 6;
/** 줄기 밑면 다각형 변 수 */
const TRUNK_SIDES = 4;
/** 줄기 반지름 = 수관 반지름 × 비율 (최소값 있음) */
const TRUNK_RADIUS_RATIO = 0.12;
const MIN_TRUNK_RADIUS = 0.25;

export const TRUNK_COLOR = '#4b3a2a';
const TRUNK_RGB: Rgb = parseHexColor(TRUNK_COLOR);

/** 최종 나무 수 상한 */
export const MAX_TREES = 15000;
/** 나무 한 그루의 최대 피처 수 (줄기 1 + 침엽수형 수관 3단) */
export const MAX_FEATURES_PER_TREE = 4;
/** 나무 소스 전체 피처 수 예산 (재생 중 끊김 방지) */
export const MAX_TREE_FEATURES = 60000;

/** 샘플 색을 어둡게 하는 배율 범위 (수관 그늘·위성영상보다 짙은 잎 색) */
const MIN_SHADE_FACTOR = 0.72;
const SHADE_FACTOR_RANGE = 0.16;
/** 붉은·푸른 기 변주 폭 (±절반) */
const TINT_RANGE = 0.1;
/** 변주값에서 색조용 두 번째 난수를 뽑는 배율 */
const TINT_SCRAMBLE = 7.31;

/** 높이·수관 크기·형태 해시에 쓰는 구분값 */
const HEIGHT_SALT = 1;
const RADIUS_SALT = 2;
const FORM_SALT = 4;
/** 침엽수형 비율 */
const CONIFER_RATIO = 0.5;

/** 수관 한 단 */
export interface CrownTier {
  /** 수관 반지름 대비 이 단 반지름 */
  radiusRatio: number;
  /** 수관 전체 높이 대비 이 단 높이 (단 합계 1) */
  heightRatio: number;
  /** 색 밝기 배율 (위 단일수록 조금 밝게) */
  lightness: number;
}

export interface TreeFormProfile {
  /** 수관이 시작되는 높이 비율 (줄기는 0 ~ 이 비율) */
  crownBaseRatio: number;
  /** 아래 단부터 위 단 순서 */
  tiers: CrownTier[];
}

/** fill-extrusion은 위로 좁아지지 않으므로 굵기가 다른 단을 쌓아 실루엣을 만든다 */
export const TREE_FORM_PROFILES: Record<TreeForm, TreeFormProfile> = {
  [TreeForm.CONIFER]: {
    crownBaseRatio: 0.25,
    tiers: [
      { radiusRatio: 1, heightRatio: 0.42, lightness: 1 },
      { radiusRatio: 0.72, heightRatio: 0.33, lightness: 1.06 },
      { radiusRatio: 0.4, heightRatio: 0.25, lightness: 1.12 },
    ],
  },
  [TreeForm.BROADLEAF]: {
    crownBaseRatio: 0.35,
    tiers: [
      { radiusRatio: 1, heightRatio: 0.55, lightness: 1 },
      { radiusRatio: 0.78, heightRatio: 0.45, lightness: 1.08 },
    ],
  },
};

export interface TreeShape {
  /** 나무 전체 높이 (m) */
  height: number;
  /** 수관(맨 아래 단) 반지름 (m) */
  crownRadius: number;
  form: TreeForm;
}

export interface TreeFeatureProperties {
  part: TreePart;
  /** 입체 밑면 높이 (m, 지면 기준) */
  base: number;
  /** 입체 윗면 높이 (m, 지면 기준) */
  height: number;
  /** 색 채널 (0–255 정수). 장면 조명이 밝기 계수를 곱해 그린다 */
  r: number;
  g: number;
  b: number;
}

export type TreeFeature = Feature<Polygon, TreeFeatureProperties>;

/** (seed, index, salt)로 결정되는 [0, 1) 난수 (공용 32비트 해시) */
export const hashUnit = (seed: number, index: number, salt: number): number => hashToUnit(seed, index, salt);

/** 나무 index의 높이·수관 반지름·형태 (시드 고정 변주) */
export const deriveTreeShape = (seed: number, index: number): TreeShape => ({
  height: MIN_TREE_HEIGHT + (MAX_TREE_HEIGHT - MIN_TREE_HEIGHT) * hashUnit(seed, index, HEIGHT_SALT),
  crownRadius: MIN_CROWN_RADIUS + (MAX_CROWN_RADIUS - MIN_CROWN_RADIUS) * hashUnit(seed, index, RADIUS_SALT),
  form: hashUnit(seed, index, FORM_SALT) < CONIFER_RATIO ? TreeForm.CONIFER : TreeForm.BROADLEAF,
});

/**
 * 위성영상 샘플 색(0–255)으로 나무 색을 만든다.
 * 약간 어둡게 하고 variation(0–1)에 따라 밝기·색조를 조금씩 바꾸되 녹색이 가장 큰 채널이 되게 한다.
 */
export const shadeTreeColor = (r: number, g: number, b: number, variation: number): Rgb => {
  const factor = MIN_SHADE_FACTOR + SHADE_FACTOR_RANGE * variation;
  const tint = ((variation * TINT_SCRAMBLE) % 1) - 0.5;
  const red = clampChannel(r) * factor * (1 + tint * TINT_RANGE);
  const blue = clampChannel(b) * factor * (1 - tint * TINT_RANGE);
  const green = Math.max(clampChannel(g) * factor, red, blue);

  return [clampChannel(red), clampChannel(green), clampChannel(blue)];
};

const toPolygon = (ring: GeoPoint[]): Polygon => ({
  type: 'Polygon',
  coordinates: [ring.map((point) => [point.lng, point.lat])],
});

const createFeature = (
  ring: GeoPoint[],
  part: TreePart,
  base: number,
  height: number,
  color: Rgb,
): TreeFeature => ({
  type: 'Feature',
  geometry: toPolygon(ring),
  properties: { part, base, height, r: color[0], g: color[1], b: color[2] },
});

const lightenColor = (color: Rgb, lightness: number): Rgb => [
  clampChannel(color[0] * lightness),
  clampChannel(color[1] * lightness),
  clampChannel(color[2] * lightness),
];

/**
 * 나무 한 그루 = 줄기(지면 ~ 수관 시작) + 수관 단(침엽수형 3단, 활엽수형 2단).
 * 단은 위로 갈수록 좁고 조금 밝으며, 각 단 밑면은 아래 단 윗면과 같다. 맨 위 단만 CROWN_TOP.
 */
export const buildTreeFeatures = (center: GeoPoint, shape: TreeShape, color: Rgb): TreeFeature[] => {
  const profile = TREE_FORM_PROFILES[shape.form];
  const crownBase = shape.height * profile.crownBaseRatio;
  const crownHeight = shape.height - crownBase;
  const trunkRadius = Math.max(MIN_TRUNK_RADIUS, shape.crownRadius * TRUNK_RADIUS_RATIO);
  const features: TreeFeature[] = [
    createFeature(buildTreeRing(center, trunkRadius, TRUNK_SIDES), TreePart.TRUNK, 0, crownBase, TRUNK_RGB),
  ];
  const lastIndex = profile.tiers.length - 1;
  let tierBase = crownBase;

  profile.tiers.forEach((tier, index) => {
    const isTop = index === lastIndex;
    // 마지막 단은 누적 오차 없이 나무 높이에 맞춘다
    const tierTop = isTop ? shape.height : tierBase + crownHeight * tier.heightRatio;

    features.push(
      createFeature(
        buildTreeRing(center, shape.crownRadius * tier.radiusRatio, CROWN_SIDES),
        isTop ? TreePart.CROWN_TOP : TreePart.CROWN,
        tierBase,
        tierTop,
        lightenColor(color, tier.lightness),
      ),
    );
    tierBase = tierTop;
  });

  return features;
};
