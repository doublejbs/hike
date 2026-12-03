import { describe, expect, it } from 'vitest';
import treeSpritesJson from '@renderer/assets/trees/TreeSprites.json';
import { TreeForm } from '@renderer/model/TreeForm';
import { TreeSpecies } from '@renderer/model/TreeSpecies';
import type { TreeSpriteCatalog, TreeSpriteSheet } from '@renderer/util/TreeSpriteCatalog';
import { TREE_SPECIES_LIST, parseTreeSpriteCatalog } from '@renderer/util/TreeSpriteCatalog';
import {
  ALPHA_CUTOFF,
  BROADLEAF_HEIGHT_RATIO,
  MAX_SPRITE_TINT,
  MIN_SPRITE_TINT,
  chooseTreeSpecies,
  compensateMipAlpha,
  computeBillboardRight,
  computeMaxSpriteLod,
  computeSpriteQuad,
  computeSpriteTint,
  computeViewAzimuthDeg,
  describeTreeSprite,
  resolveSpriteHeight,
  selectSpriteCell,
} from '@renderer/util/TreeSpriteMath';

type Vector3 = [number, number, number];

const requireCatalog = (): TreeSpriteCatalog => {
  const catalog = parseTreeSpriteCatalog(treeSpritesJson);

  if (!catalog) {
    throw new Error('TreeSprites.json을 읽지 못했습니다.');
  }

  return catalog;
};

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

const cross = (a: Vector3, b: Vector3): Vector3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const normalize = (v: Vector3): Vector3 => {
  const length = Math.hypot(v[0], v[1], v[2]);

  return [v[0] / length, v[1] / length, v[2] / length];
};

/**
 * scripts/tree-sprites/SpriteRenderer.mjs getViewBasis를 테스트 안에서 독립적으로 다시 쓴 것 (모델 좌표, +Y 위).
 * 카메라는 toCamera × 거리에 놓이고 up(0, 1, 0)으로 원점을 바라본다.
 */
const getScriptViewBasis = (azimuthRad: number, pitchRad: number): { toCamera: Vector3; right: Vector3 } => ({
  toCamera: [
    Math.sin(azimuthRad) * Math.cos(pitchRad),
    Math.sin(pitchRad),
    Math.cos(azimuthRad) * Math.cos(pitchRad),
  ],
  right: [Math.cos(azimuthRad), 0, -Math.sin(azimuthRad)],
});

/** three Object3D.lookAt(카메라): 카메라 z축 = toCamera, x축(화면 오른쪽) = up × z */
const computeLookAtScreenRight = (toCamera: Vector3): Vector3 => normalize(cross([0, 1, 0], toCamera));

/** 앱 규약: 지도 동쪽 = 모델 +X, 남쪽 = 모델 +Z (북쪽 = −Z) */
const toMapMeters = (model: Vector3): { east: number; north: number } => ({
  east: model[0],
  north: -model[2],
});

describe('TreeSpriteMath — 수종·높이·쿼드', () => {
  it('침엽수형은 전나무/소나무, 활엽수형은 활엽수', () => {
    expect(chooseTreeSpecies(TreeForm.CONIFER, 0.1)).toBe(TreeSpecies.FIR);
    expect(chooseTreeSpecies(TreeForm.CONIFER, 0.9)).toBe(TreeSpecies.PINE);
    expect(chooseTreeSpecies(TreeForm.BROADLEAF, 0.1)).toBe(TreeSpecies.BROADLEAF);
    expect(chooseTreeSpecies(TreeForm.BROADLEAF, 0.9)).toBe(TreeSpecies.BROADLEAF);
  });

  it('활엽수는 높이를 0.75배로 낮추고 침엽수는 그대로', () => {
    expect(resolveSpriteHeight(TreeSpecies.FIR, 10)).toBe(10);
    expect(resolveSpriteHeight(TreeSpecies.PINE, 6)).toBe(6);
    expect(resolveSpriteHeight(TreeSpecies.BROADLEAF, 10)).toBeCloseTo(10 * BROADLEAF_HEIGHT_RATIO);
    expect(BROADLEAF_HEIGHT_RATIO).toBe(0.75);
  });

  it('describeTreeSprite는 좌표 해시로 결정적이고 수종 3종이 모두 섞인다', () => {
    const first = describeTreeSprite(7, 123, TreeForm.CONIFER, 9);

    expect(describeTreeSprite(7, 123, TreeForm.CONIFER, 9)).toEqual(first);
    expect(first.rotationRad).toBeGreaterThanOrEqual(0);
    expect(first.rotationRad).toBeLessThan(Math.PI * 2);

    const species = new Set<TreeSpecies>();

    for (let index = 0; index < 200; index += 1) {
      species.add(
        describeTreeSprite(7, index, index % 2 === 0 ? TreeForm.CONIFER : TreeForm.BROADLEAF, 9).species,
      );
    }

    expect(species.size).toBe(3);
  });

  it('쿼드 크기·오프셋은 셀 월드 크기·앵커에서 원하는 높이로 스케일한다', () => {
    const catalog = requireCatalog();
    const fir = catalog[TreeSpecies.FIR];
    const quad = computeSpriteQuad(fir, 10);
    const scale = 10 / fir.treeHeight;

    expect(quad.width).toBeCloseTo(fir.cellWorldWidth * scale);
    expect(quad.height).toBeCloseTo(fir.cellWorldHeight * scale);
    // 밑동(앵커)이 원점: 왼쪽 끝은 −u × 폭, 아래 끝은 −(1 − v) × 높이
    expect(quad.left).toBeCloseTo(-fir.anchor.u * quad.width);
    expect(quad.bottom).toBeCloseTo(-(1 - fir.anchor.v) * quad.height);
    // 앵커 위로 보이는 부분(v × 높이)이 나무 높이보다 크거나 같다 (셀 위 여백 포함)
    expect(quad.height * fir.anchor.v).toBeGreaterThanOrEqual(10 - 1e-6);

    const broadleaf = computeSpriteQuad(catalog[TreeSpecies.BROADLEAF], 8);

    // 활엽수 셀은 가로가 길다 (셀 크기가 수종마다 다르다)
    expect(broadleaf.width).toBeGreaterThan(broadleaf.height);
  });
});

describe('TreeSpriteMath — 방위 → 셀', () => {
  const sheet: Pick<TreeSpriteSheet, 'azimuthsDeg' | 'cellCount'> = {
    azimuthsDeg: [0, 45, 90, 135, 180, 225, 270, 315],
    cellCount: 8,
  };

  it('카메라 방위: 남쪽(+Z) 0°, 동쪽(+X) 90°, 북쪽 180°, 서쪽 270°', () => {
    expect(computeViewAzimuthDeg(0, -10)).toBeCloseTo(0);
    expect(computeViewAzimuthDeg(10, 0)).toBeCloseTo(90);
    expect(computeViewAzimuthDeg(0, 10)).toBeCloseTo(180);
    expect(computeViewAzimuthDeg(-10, 0)).toBeCloseTo(270);
    expect(computeViewAzimuthDeg(0, 0)).toBe(0);
  });

  it('가장 가까운 셀을 고르고 회전 오프셋만큼 밀린다', () => {
    expect(selectSpriteCell(0, 0, sheet)).toBe(0);
    expect(selectSpriteCell(22, 0, sheet)).toBe(0);
    expect(selectSpriteCell(23, 0, sheet)).toBe(1);
    expect(selectSpriteCell(90, 0, sheet)).toBe(2);
    expect(selectSpriteCell(350, 0, sheet)).toBe(0);
    expect(selectSpriteCell(337, 0, sheet)).toBe(7);
    expect(selectSpriteCell(90, 90, sheet)).toBe(0);
    expect(selectSpriteCell(0, 90, sheet)).toBe(6);
    expect(selectSpriteCell(0, 720 + 45, sheet)).toBe(7);
  });

  it('셀 인덱스는 항상 0 ~ cellCount − 1', () => {
    for (let azimuth = -720; azimuth <= 720; azimuth += 7) {
      const cell = selectSpriteCell(azimuth, 33, sheet);

      expect(Number.isInteger(cell)).toBe(true);
      expect(cell).toBeGreaterThanOrEqual(0);
      expect(cell).toBeLessThan(8);
    }
  });

  it('빌보드 오른쪽은 시선 방향 × 위 (카메라가 남쪽이면 동쪽, 동쪽이면 북쪽)', () => {
    const south = computeBillboardRight(0, -50);
    const east = computeBillboardRight(50, 0);

    expect(south.east).toBeCloseTo(1);
    expect(south.north).toBeCloseTo(0);
    expect(east.east).toBeCloseTo(0);
    expect(east.north).toBeCloseTo(1);
    // 카메라가 밑동 바로 위면 셰이더처럼 남쪽에서 본 것으로 둔다
    const above = computeBillboardRight(0, 0);

    expect(above.east).toBeCloseTo(1);
    expect(above.north).toBeCloseTo(0);
  });
});

describe('TreeSpriteMath — 셀 규약(conventions)과 렌더 스크립트 뷰 기저 일치', () => {
  const pitchRad = toRadians(12);

  it('메타데이터 규약 문구: +Z에서 시작해 +X 쪽으로, 위에서 볼 때 반시계', () => {
    const conventions = (treeSpritesJson as unknown as { conventions: Record<string, string> }).conventions;

    expect(conventions.cells).toContain('+Z 에서 시작해 +X 쪽으로');
    expect(conventions.cells).toContain('반시계');

    const start = getScriptViewBasis(0, pitchRad).toCamera;
    const quarter = getScriptViewBasis(Math.PI / 2, pitchRad).toCamera;

    // 방위 0 = +Z, 방위 90° = +X
    expect(start[0]).toBeCloseTo(0);
    expect(start[2]).toBeGreaterThan(0);
    expect(quarter[0]).toBeGreaterThan(0);
    expect(quarter[2]).toBeCloseTo(0);
    // +Z → +X 회전축이 +Y(위)를 향하므로 위에서 내려다보면 반시계
    expect(cross(start, quarter)[1]).toBeGreaterThan(0);
  });

  it('방위 a로 찍은 셀을 그 방위에 선 지도 카메라가 고른다 (모든 수종·셀, 경계 안쪽 흔들림 포함)', () => {
    const catalog = requireCatalog();

    TREE_SPECIES_LIST.forEach((species) => {
      const sheet = catalog[species];
      const step = 360 / sheet.cellCount;

      sheet.azimuthsDeg.forEach((azimuthDeg, cell) => {
        [-step * 0.45, 0, step * 0.45].forEach((jitter) => {
          const { toCamera } = getScriptViewBasis(toRadians(azimuthDeg + jitter), pitchRad);
          const camera = toMapMeters([toCamera[0] * 100, toCamera[1] * 100, toCamera[2] * 100]);
          const viewAzimuth = computeViewAzimuthDeg(camera.east, camera.north);

          expect(selectSpriteCell(viewAzimuth, 0, sheet)).toBe(cell);
        });
      });
    });
  });

  it('좌우 반전 없음: 빌보드 화면 오른쪽 = 스크립트 right = three lookAt 카메라 x축', () => {
    const catalog = requireCatalog();
    const sheet = catalog[TreeSpecies.FIR];

    sheet.azimuthsDeg.forEach((azimuthDeg) => {
      const { toCamera, right } = getScriptViewBasis(toRadians(azimuthDeg), pitchRad);
      const lookAtRight = computeLookAtScreenRight(toCamera);
      const camera = toMapMeters(toCamera);
      const billboard = computeBillboardRight(camera.east, camera.north);
      // 지도 동·북 → 모델 X·Z (Z = −북)
      const billboardModel: Vector3 = [billboard.east, 0, -billboard.north];

      right.forEach((component, index) => {
        expect(lookAtRight[index]).toBeCloseTo(component, 10);
        expect(billboardModel[index]).toBeCloseTo(component, 10);
      });
    });
  });
});

describe('TreeSpriteMath — 틴트·밉', () => {
  it('위성영상 색 / 잎색 비율을 약하게 곱하고 클램프한다', () => {
    const leaf: [number, number, number] = [65, 70, 33];

    expect(computeSpriteTint(leaf, leaf)).toEqual([1, 1, 1]);

    const darker = computeSpriteTint([40, 55, 30], leaf);

    darker.forEach((channel) => {
      expect(channel).toBeLessThanOrEqual(1);
      expect(channel).toBeGreaterThanOrEqual(MIN_SPRITE_TINT);
    });
    expect(darker[0]).toBeLessThan(darker[1]);

    const extreme = computeSpriteTint([255, 255, 255], [10, 10, 10]);

    expect(extreme).toEqual([MAX_SPRITE_TINT, MAX_SPRITE_TINT, MAX_SPRITE_TINT]);
    expect(computeSpriteTint([0, 0, 0], [200, 200, 200])).toEqual([
      MIN_SPRITE_TINT,
      MIN_SPRITE_TINT,
      MIN_SPRITE_TINT,
    ]);
  });

  it('밉 단계에 따라 알파를 보정해 먼 나무가 얇아지지 않게 한다', () => {
    expect(compensateMipAlpha(0.4, 0)).toBeCloseTo(0.4);
    expect(compensateMipAlpha(0.4, 4)).toBeGreaterThan(ALPHA_CUTOFF);
    expect(compensateMipAlpha(0.4, -2)).toBeCloseTo(0.4);
    expect(compensateMipAlpha(0, 6)).toBe(0);
  });

  it('최대 밉 단계는 셀의 짧은 변 기준으로 이웃 셀 번짐을 막는다', () => {
    expect(computeMaxSpriteLod(384, 512)).toBe(5);
    expect(computeMaxSpriteLod(512, 384)).toBe(5);
    expect(computeMaxSpriteLod(4, 4)).toBe(0);
  });
});
