import type { Rgb } from '@shared/util/Color';
import { clamp, lerp } from '@shared/util/MathUtil';
import { TreeForm } from '@renderer/model/TreeForm';
import { TreeSpecies } from '@renderer/model/TreeSpecies';
import { hashUnit } from './TreeAppearance';
import type { TreeSpriteSheet } from './TreeSpriteCatalog';

/*
 * 실사 나무 스프라이트의 순수 계산: 수종·높이·쿼드, 방위 → 셀, 빌보드 방향, 틴트·밉 (React·지도·three 의존 없음).
 * 셰이더(TreeSpriteShaders)는 셀 선택·쿼드 배치·빌보드 방향을 같은 식으로 GPU에서 계산한다.
 * 메타데이터 파싱은 TreeSpriteCatalog, 조명은 TreeSpriteLighting, 버퍼 패킹은 TreeSpriteBatch.
 */

export const DEGREES_PER_RADIAN = 180 / Math.PI;
export const FULL_TURN_DEGREES = 360;
export const HALF_TURN_DEGREES = 180;
const FULL_TURN_RADIANS = Math.PI * 2;
/** 카메라가 밑동에 이보다 가까우면(수평 m) 남쪽에서 본 것으로 둔다 (셰이더와 같은 값) */
const MIN_BILLBOARD_DISTANCE = 1e-3;

/** 좌표 해시 구분값 (TreeAppearance의 1–4와 겹치지 않게) */
const SPECIES_SALT = 5;
const ROTATION_SALT = 6;
/** 침엽수형 중 전나무 비율 (나머지는 소나무) */
const FIR_RATIO = 0.5;

/** 활엽수 스프라이트는 수관 폭이 높이의 약 1.5배라 같은 높이면 너무 커 보이므로 높이를 낮춘다 */
export const BROADLEAF_HEIGHT_RATIO = 0.75;

/** 틴트 = 1 + (위성영상 색 / 잎색 − 1) × 세기. 스프라이트 사진 색을 살짝만 맞춘다 */
const TINT_STRENGTH = 0.5;

export const MIN_SPRITE_TINT = 0.75;
export const MAX_SPRITE_TINT = 1.3;
/** 어두운 채널에서 비율이 튀지 않게 더하는 값 */
const TINT_SMOOTHING = 1;

/** 알파 컷아웃 임계값 */
export const ALPHA_CUTOFF = 0.5;
/** 밉 단계마다 알파를 키우는 비율 — 축소된 밉에서 얇은 잎이 평균되어 임계 아래로 사라지는 것을 막는다 */
export const ALPHA_MIP_SCALE = 0.25;
/** 가장 작은 밉에서도 셀의 짧은 변이 이 픽셀 이상 (이웃 셀 번짐 방지) */
const MIN_MIP_CELL_PIXELS = 8;

/** 도형 나무 형태 → 수종. 침엽수형은 unit(0–1)으로 전나무·소나무를 나눈다 */
export const chooseTreeSpecies = (form: TreeForm, unit: number): TreeSpecies => {
  if (form === TreeForm.BROADLEAF) {
    return TreeSpecies.BROADLEAF;
  }

  return unit < FIR_RATIO ? TreeSpecies.FIR : TreeSpecies.PINE;
};

/** 기존 나무 높이(6–14 m) → 스프라이트 높이 (활엽수는 낮게) */
export const resolveSpriteHeight = (species: TreeSpecies, height: number): number =>
  species === TreeSpecies.BROADLEAF ? height * BROADLEAF_HEIGHT_RATIO : height;

export interface TreeSpriteDescription {
  species: TreeSpecies;
  /** 스프라이트 높이 (m) */
  height: number;
  /** 나무별 고정 회전 오프셋 (라디안, 0 ~ 2π) */
  rotationRad: number;
}

/** 좌표 해시(index)로 수종·높이·회전 오프셋을 정한다 (같은 장소의 나무는 늘 같다) */
export const describeTreeSprite = (
  seed: number,
  index: number,
  form: TreeForm,
  height: number,
): TreeSpriteDescription => {
  const species = chooseTreeSpecies(form, hashUnit(seed, index, SPECIES_SALT));

  return {
    species,
    height: resolveSpriteHeight(species, height),
    rotationRad: hashUnit(seed, index, ROTATION_SALT) * FULL_TURN_RADIANS,
  };
};

/** 밑동(앵커)을 원점으로 한 빌보드 사각형 (m) */
export interface SpriteQuad {
  width: number;
  height: number;
  /** 왼쪽 끝의 수평 오프셋 (밑동 기준, 음수) */
  left: number;
  /** 아래 끝의 수직 오프셋 (밑동 기준, 0 이하) */
  bottom: number;
}

/** 원본 모델 높이를 treeHeight(m)로 맞출 때 셀 전체 사각형의 크기·위치 */
export const computeSpriteQuad = (sheet: TreeSpriteSheet, treeHeight: number): SpriteQuad => {
  const scale = treeHeight / sheet.treeHeight;
  const width = sheet.cellWorldWidth * scale;
  const height = sheet.cellWorldHeight * scale;

  return { width, height, left: -sheet.anchor.u * width, bottom: -(1 - sheet.anchor.v) * height };
};

const normalizeDegrees = (degrees: number): number => {
  const wrapped = degrees % FULL_TURN_DEGREES;

  return wrapped < 0 ? wrapped + FULL_TURN_DEGREES : wrapped;
};

/**
 * 나무에서 본 카메라의 수평 방위 (도, 스프라이트 규약). 지도 동쪽 = 모델 +X, 남쪽 = 모델 +Z로 두므로
 * 남쪽 0°, 동쪽 90°, 북쪽 180°, 서쪽 270° (위에서 볼 때 반시계).
 */
export const computeViewAzimuthDeg = (eastMeters: number, northMeters: number): number => {
  if (eastMeters === 0 && northMeters === 0) {
    return 0;
  }

  return normalizeDegrees(Math.atan2(eastMeters, -northMeters) * DEGREES_PER_RADIAN);
};

/** 카메라 방위 − 나무 회전 오프셋에 가장 가까운 셀 인덱스 (셰이더와 같은 식) */
export const selectSpriteCell = (
  viewAzimuthDeg: number,
  rotationDeg: number,
  sheet: Pick<TreeSpriteSheet, 'azimuthsDeg' | 'cellCount'>,
): number => {
  const step = FULL_TURN_DEGREES / sheet.cellCount;
  const relative = viewAzimuthDeg - rotationDeg - (sheet.azimuthsDeg[0] ?? 0);
  const index = Math.floor(relative / step + 0.5) % sheet.cellCount;

  return index < 0 ? index + sheet.cellCount : index;
};

/**
 * 수직축 원통형 빌보드의 화면 오른쪽 방향 (로컬 동·북 단위 벡터). 셰이더의 `right = vec2(-direction.y, direction.x)`와 같다.
 * toCamera는 밑동에서 카메라까지의 수평 거리(동·북 m).
 */
export const computeBillboardRight = (
  toCameraEast: number,
  toCameraNorth: number,
): { east: number; north: number } => {
  const distance = Math.hypot(toCameraEast, toCameraNorth);
  const direction =
    distance > MIN_BILLBOARD_DISTANCE
      ? { east: toCameraEast / distance, north: toCameraNorth / distance }
      : { east: 0, north: -1 };

  return { east: -direction.north, north: direction.east };
};

/** 위성영상 픽셀 색(sRGB) / 스프라이트 잎색 비율을 약하게 곱하는 틴트 (채널별, 클램프) */
export const computeSpriteTint = (pixel: Rgb, leafColor: Rgb): Rgb => {
  const tintChannel = (index: number): number => {
    const ratio = ((pixel[index] ?? 0) + TINT_SMOOTHING) / ((leafColor[index] ?? 0) + TINT_SMOOTHING);

    return clamp(lerp(1, ratio, TINT_STRENGTH), MIN_SPRITE_TINT, MAX_SPRITE_TINT);
  };

  return [tintChannel(0), tintChannel(1), tintChannel(2)];
};

/** 밉 단계(lod)만큼 알파를 키운다 (셰이더와 같은 식, 0–1) */
export const compensateMipAlpha = (alpha: number, lod: number): number =>
  clamp(alpha * (1 + Math.max(0, lod) * ALPHA_MIP_SCALE), 0, 1);

/** 셀의 짧은 변이 MIN_MIP_CELL_PIXELS 이상 남는 최대 밉 단계 */
export const computeMaxSpriteLod = (cellWidth: number, cellHeight: number): number =>
  Math.max(0, Math.floor(Math.log2(Math.min(cellWidth, cellHeight) / MIN_MIP_CELL_PIXELS)));
