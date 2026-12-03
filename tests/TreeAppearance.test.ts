import { describe, expect, it } from 'vitest';
import { TreeForm } from '@renderer/model/TreeForm';
import { TreePart } from '@renderer/model/TreePart';
import type { TreeFeature } from '@renderer/util/TreeAppearance';
import {
  MAX_CROWN_RADIUS,
  MAX_FEATURES_PER_TREE,
  MAX_TREES,
  MAX_TREE_FEATURES,
  MAX_TREE_HEIGHT,
  MIN_CROWN_RADIUS,
  MIN_TREE_HEIGHT,
  TREE_FORM_PROFILES,
  buildTreeFeatures,
  deriveTreeShape,
  hashUnit,
  shadeTreeColor,
} from '@renderer/util/TreeAppearance';

const CENTER = { lng: 127, lat: 37 };
const COLOR: [number, number, number] = [64, 90, 48];

const isChannel = (value: number): boolean => Number.isInteger(value) && value >= 0 && value <= 255;

/** 링 꼭짓점에서 중심까지 거리의 최댓값 (경위도 단위, 비교용) */
const measureRingRadius = (feature: TreeFeature): number => {
  const ring = feature.geometry.coordinates[0] ?? [];

  return Math.max(...ring.map(([lng = 0, lat = 0]) => Math.hypot(lng - CENTER.lng, lat - CENTER.lat)));
};

const sumChannels = (feature: TreeFeature): number =>
  feature.properties.r + feature.properties.g + feature.properties.b;

describe('TreeAppearance', () => {
  it('해시는 결정적이고 [0, 1) 범위다', () => {
    expect(hashUnit(7, 3, 1)).toBe(hashUnit(7, 3, 1));
    expect(hashUnit(7, 3, 1)).not.toBe(hashUnit(7, 4, 1));
    expect(hashUnit(7, 3, 1)).not.toBe(hashUnit(7, 3, 2));

    for (let i = 0; i < 500; i += 1) {
      const value = hashUnit(11, i, 0);

      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('나무 높이·수관 반지름은 범위 안에서 시드 기반으로 변주된다', () => {
    const shapes = Array.from({ length: 300 }, (_, index) => deriveTreeShape(5, index));

    for (const shape of shapes) {
      expect(shape.height).toBeGreaterThanOrEqual(MIN_TREE_HEIGHT);
      expect(shape.height).toBeLessThanOrEqual(MAX_TREE_HEIGHT);
      expect(shape.crownRadius).toBeGreaterThanOrEqual(MIN_CROWN_RADIUS);
      expect(shape.crownRadius).toBeLessThanOrEqual(MAX_CROWN_RADIUS);
    }

    expect(new Set(shapes.map((shape) => shape.height.toFixed(2))).size).toBeGreaterThan(100);
    expect(deriveTreeShape(5, 42)).toEqual(deriveTreeShape(5, 42));
    expect(deriveTreeShape(6, 42)).not.toEqual(deriveTreeShape(5, 42));
  });

  it('나무 색은 샘플 픽셀보다 조금 어둡고 녹색 기조를 유지한다', () => {
    const [r, g, b] = [72, 104, 58];

    for (const variation of [0, 0.5, 0.999]) {
      const [outR, outG, outB] = shadeTreeColor(r, g, b, variation);

      expect([outR, outG, outB].every(isChannel)).toBe(true);
      expect(outR + outG + outB).toBeLessThan(r + g + b);
      expect(outR + outG + outB).toBeGreaterThan((r + g + b) * 0.5);
      expect(outG).toBeGreaterThanOrEqual(outR);
      expect(outG).toBeGreaterThanOrEqual(outB);
    }

    expect(shadeTreeColor(r, g, b, 0)).not.toEqual(shadeTreeColor(r, g, b, 0.999));
    expect(shadeTreeColor(r, g, b, 0.3)).toEqual(shadeTreeColor(r, g, b, 0.3));
  });

  it('범위를 벗어난 채널 값도 0–255 정수 채널로 만든다', () => {
    expect(shadeTreeColor(400, -20, 300, 0.5).every(isChannel)).toBe(true);
  });

  it('침엽수형과 활엽수형이 좌표 해시로 섞인다', () => {
    const forms = Array.from({ length: 400 }, (_, index) => deriveTreeShape(5, index).form);
    const coniferCount = forms.filter((form) => form === TreeForm.CONIFER).length;

    expect(coniferCount).toBeGreaterThan(100);
    expect(coniferCount).toBeLessThan(300);
    expect(forms.every((form) => form === TreeForm.CONIFER || form === TreeForm.BROADLEAF)).toBe(true);
  });

  it('침엽수형 수관은 3단, 활엽수형은 2단이고 활엽수형 위 단이 더 넓다', () => {
    expect(TREE_FORM_PROFILES[TreeForm.CONIFER].tiers).toHaveLength(3);
    expect(TREE_FORM_PROFILES[TreeForm.BROADLEAF].tiers).toHaveLength(2);

    const coniferTop = TREE_FORM_PROFILES[TreeForm.CONIFER].tiers.at(-1)!;
    const broadleafTop = TREE_FORM_PROFILES[TreeForm.BROADLEAF].tiers.at(-1)!;

    expect(broadleafTop.radiusRatio).toBeGreaterThan(coniferTop.radiusRatio);

    for (const profile of Object.values(TREE_FORM_PROFILES)) {
      const heightSum = profile.tiers.reduce((sum, tier) => sum + tier.heightRatio, 0);

      expect(heightSum).toBeCloseTo(1, 6);
      expect(profile.tiers[0]?.radiusRatio).toBe(1);
      expect(profile.crownBaseRatio).toBeGreaterThan(0);
      expect(profile.crownBaseRatio).toBeLessThan(0.5);
    }
  });

  for (const form of [TreeForm.CONIFER, TreeForm.BROADLEAF]) {
    it(`${form}: 줄기 + 수관 단으로 쌓고, 단은 위로 갈수록 좁고 조금 밝으며 높이가 끊김 없이 이어진다`, () => {
      const shape = { height: 10, crownRadius: 2.5, form };
      const profile = TREE_FORM_PROFILES[form];
      const features = buildTreeFeatures(CENTER, shape, COLOR);
      const [trunk, ...crowns] = features;

      expect(features).toHaveLength(1 + profile.tiers.length);
      expect(features.length).toBeLessThanOrEqual(MAX_FEATURES_PER_TREE);
      expect(trunk?.properties.part).toBe(TreePart.TRUNK);
      expect(trunk?.properties.base).toBe(0);
      expect(trunk?.properties.height).toBeCloseTo(10 * profile.crownBaseRatio, 6);

      // 맨 위 단만 CROWN_TOP (더 큰 줌에서만 그린다)
      crowns.forEach((crown, index) => {
        expect(crown.properties.part).toBe(index === crowns.length - 1 ? TreePart.CROWN_TOP : TreePart.CROWN);
      });

      // base/height 연속성: 줄기 윗면 = 첫 단 밑면, 각 단 윗면 = 다음 단 밑면, 마지막 단 윗면 = 나무 높이
      let previousTop = trunk!.properties.height;

      for (const crown of crowns) {
        expect(crown.properties.base).toBeCloseTo(previousTop, 6);
        expect(crown.properties.height).toBeGreaterThan(crown.properties.base);
        previousTop = crown.properties.height;
      }

      expect(previousTop).toBeCloseTo(10, 6);

      // 단별 반지름 감소, 위 단일수록 같거나 밝게
      for (let i = 1; i < crowns.length; i += 1) {
        expect(measureRingRadius(crowns[i]!)).toBeLessThan(measureRingRadius(crowns[i - 1]!));
        expect(sumChannels(crowns[i]!)).toBeGreaterThan(sumChannels(crowns[i - 1]!));
      }

      expect(crowns[0]!.properties.r).toBe(COLOR[0]);
      expect(crowns[0]!.properties.g).toBe(COLOR[1]);
      expect(crowns[0]!.properties.b).toBe(COLOR[2]);
      expect(measureRingRadius(trunk!)).toBeLessThan(measureRingRadius(crowns.at(-1)!));

      for (const feature of features) {
        const ring = feature.geometry.coordinates[0] ?? [];

        expect(ring.length).toBeGreaterThanOrEqual(4);
        expect(ring[0]).toEqual(ring.at(-1));
        expect([feature.properties.r, feature.properties.g, feature.properties.b].every(isChannel)).toBe(
          true,
        );
      }
    });
  }

  it('같은 입력이면 같은 피처를 만든다 (결정성)', () => {
    const shape = deriveTreeShape(9, 1234);

    expect(buildTreeFeatures(CENTER, shape, COLOR)).toEqual(buildTreeFeatures(CENTER, shape, COLOR));
  });

  it('최대 나무 수 × 나무당 최대 피처 수가 피처 예산(약 6만) 이하다', () => {
    expect(MAX_FEATURES_PER_TREE).toBe(4);
    expect(MAX_TREES * MAX_FEATURES_PER_TREE).toBeLessThanOrEqual(MAX_TREE_FEATURES);
    expect(MAX_TREE_FEATURES).toBeLessThanOrEqual(60000);
  });
});
