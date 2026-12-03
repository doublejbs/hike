import type { Rgb } from '@shared/util/Color';
import { MAX_CHANNEL } from '@shared/util/Color';
import { isRecord } from '@shared/util/TypeGuard';
import { TreeSpecies } from '@renderer/model/TreeSpecies';
import { FULL_TURN_DEGREES } from './TreeSpriteMath';

/*
 * 나무 스프라이트 메타데이터(TreeSprites.json) 타입과 파싱·타입 가드 (React·지도·three 의존 없음).
 */

/** 수종 아틀라스 하나의 메타데이터 (TreeSprites.json의 species 항목) */
export interface TreeSpriteSheet {
  image: string;
  atlasWidth: number;
  atlasHeight: number;
  cellCount: number;
  cellWidth: number;
  cellHeight: number;
  /** 셀 i를 찍은 카메라 방위 (도). 0은 모델 +Z, +X 쪽으로 증가. 같은 간격이어야 한다 */
  azimuthsDeg: number[];
  /** 원본 모델 높이 (m) */
  treeHeight: number;
  /** 셀 전체가 나타내는 원본 모델 크기 (m) */
  cellWorldWidth: number;
  cellWorldHeight: number;
  /** 밑동의 셀 내 정규화 좌표. u 왼쪽→오른쪽, v 위→아래 */
  anchor: { u: number; v: number };
  /** 불투명 잎 픽셀 평균색 (sRGB 0–255) */
  leafColor: Rgb;
}

export type TreeSpriteCatalog = Record<TreeSpecies, TreeSpriteSheet>;

/** 스프라이트 수종 전체 (아틀라스·인스턴스 버퍼·메시를 이 순서로 다룬다) */
export const TREE_SPECIES_LIST: readonly TreeSpecies[] = [
  TreeSpecies.BROADLEAF,
  TreeSpecies.FIR,
  TreeSpecies.PINE,
];

/** 방위 간격 비교 허용 오차 (도). 렌더 스크립트는 방위를 반올림 없이 저장한다 */
const AZIMUTH_TOLERANCE = 1e-6;

const isPositiveNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const isUnitNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

const isChannelNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_CHANNEL;

/** 방위가 cellCount개이고 첫 값부터 360/cellCount 간격인지 (셰이더가 이 간격을 가정한다) */
const isEvenAzimuthList = (value: unknown, cellCount: number): value is number[] => {
  if (!Array.isArray(value) || value.length !== cellCount) {
    return false;
  }

  const first: unknown = value[0];

  if (typeof first !== 'number' || !Number.isFinite(first)) {
    return false;
  }

  const step = FULL_TURN_DEGREES / cellCount;

  return value.every(
    (azimuth: unknown, index) =>
      typeof azimuth === 'number' && Math.abs(azimuth - (first + step * index)) <= AZIMUTH_TOLERANCE,
  );
};

/** TreeSprites.json의 species 항목 하나가 이 앱이 가정하는 형태(가로 아틀라스, 같은 간격 방위)인지 */
export const isTreeSpriteSheetSource = (value: unknown): value is Record<string, unknown> => {
  if (!isRecord(value)) {
    return false;
  }

  const { image, atlasWidth, atlasHeight, cellCount, cellWidth, cellHeight, anchor, leafColor } = value;

  if (typeof image !== 'string' || image.length === 0) {
    return false;
  }

  if (typeof cellCount !== 'number' || !Number.isInteger(cellCount) || cellCount < 1) {
    return false;
  }

  if (![atlasWidth, atlasHeight, cellWidth, cellHeight].every(isPositiveNumber)) {
    return false;
  }

  if (atlasWidth !== (cellWidth as number) * cellCount || atlasHeight !== cellHeight) {
    return false;
  }

  if (![value.treeHeight, value.cellWorldWidth, value.cellWorldHeight].every(isPositiveNumber)) {
    return false;
  }

  if (!isRecord(anchor) || !isUnitNumber(anchor.u) || !isUnitNumber(anchor.v)) {
    return false;
  }

  if (!isRecord(leafColor) || ![leafColor.r, leafColor.g, leafColor.b].every(isChannelNumber)) {
    return false;
  }

  return isEvenAzimuthList(value.azimuthsDeg, cellCount);
};

const toTreeSpriteSheet = (value: Record<string, unknown>): TreeSpriteSheet => {
  const anchor = value.anchor as Record<string, number>;
  const leafColor = value.leafColor as Record<string, number>;

  return {
    image: value.image as string,
    atlasWidth: value.atlasWidth as number,
    atlasHeight: value.atlasHeight as number,
    cellCount: value.cellCount as number,
    cellWidth: value.cellWidth as number,
    cellHeight: value.cellHeight as number,
    azimuthsDeg: [...(value.azimuthsDeg as number[])],
    treeHeight: value.treeHeight as number,
    cellWorldWidth: value.cellWorldWidth as number,
    cellWorldHeight: value.cellWorldHeight as number,
    anchor: { u: anchor.u!, v: anchor.v! },
    leafColor: [leafColor.r!, leafColor.g!, leafColor.b!],
  };
};

/** TreeSprites.json 전체를 읽는다. 수종 3종 중 하나라도 없거나 형태가 다르면 null */
export const parseTreeSpriteCatalog = (value: unknown): TreeSpriteCatalog | null => {
  if (!isRecord(value) || !isRecord(value.species)) {
    return null;
  }

  const species = value.species;
  const sources = TREE_SPECIES_LIST.map((key) => species[key]);

  if (!sources.every(isTreeSpriteSheetSource)) {
    return null;
  }

  const [broadleaf, fir, pine] = sources.map(toTreeSpriteSheet);

  return { [TreeSpecies.BROADLEAF]: broadleaf!, [TreeSpecies.FIR]: fir!, [TreeSpecies.PINE]: pine! };
};
