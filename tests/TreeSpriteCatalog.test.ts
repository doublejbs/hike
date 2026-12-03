import { describe, expect, it } from 'vitest';
import treeSpritesJson from '@renderer/assets/trees/TreeSprites.json';
import { TreeSpecies } from '@renderer/model/TreeSpecies';
import type { TreeSpriteCatalog } from '@renderer/util/TreeSpriteCatalog';
import {
  TREE_SPECIES_LIST,
  isTreeSpriteSheetSource,
  parseTreeSpriteCatalog,
} from '@renderer/util/TreeSpriteCatalog';

const cloneJson = (): Record<string, unknown> =>
  JSON.parse(JSON.stringify(treeSpritesJson)) as Record<string, unknown>;

const requireCatalog = (): TreeSpriteCatalog => {
  const catalog = parseTreeSpriteCatalog(treeSpritesJson);

  if (!catalog) {
    throw new Error('TreeSprites.json을 읽지 못했습니다.');
  }

  return catalog;
};

/** 수종 시트의 원본 JSON 객체 (변형 테스트용) */
const getSpeciesSource = (json: Record<string, unknown>, species: TreeSpecies): Record<string, unknown> =>
  (json.species as Record<string, Record<string, unknown>>)[species]!;

describe('TreeSpriteCatalog — 메타데이터 타입 가드', () => {
  it('수종 목록은 enum의 모든 값을 한 번씩 담는다', () => {
    expect([...TREE_SPECIES_LIST].sort()).toEqual(Object.values(TreeSpecies).sort());
  });

  it('저장소의 TreeSprites.json을 읽고, 수종마다 다른 셀 크기를 그대로 보존한다', () => {
    const catalog = requireCatalog();

    expect(catalog[TreeSpecies.BROADLEAF].cellWidth).toBe(512);
    expect(catalog[TreeSpecies.BROADLEAF].cellHeight).toBe(384);
    expect(catalog[TreeSpecies.FIR].cellWidth).toBe(384);
    expect(catalog[TreeSpecies.FIR].cellHeight).toBe(512);
    expect(catalog[TreeSpecies.PINE].cellCount).toBe(8);
    expect(catalog[TreeSpecies.PINE].leafColor).toEqual([58, 63, 40]);
    expect(catalog[TreeSpecies.FIR].anchor.v).toBeCloseTo(0.9576, 3);
  });

  it('시트 하나의 가드는 올바른 원본에만 참이다', () => {
    const json = cloneJson();

    expect(isTreeSpriteSheetSource(getSpeciesSource(json, TreeSpecies.FIR))).toBe(true);
    expect(isTreeSpriteSheetSource(null)).toBe(false);
    expect(isTreeSpriteSheetSource([])).toBe(false);
    expect(isTreeSpriteSheetSource({ image: 'Fir.png' })).toBe(false);
  });

  it('360의 약수가 아닌 셀 수도 반올림 없이 저장된 등간격 방위면 받아들인다', () => {
    const json = cloneJson();
    const source = getSpeciesSource(json, TreeSpecies.PINE);
    const cellCount = 7;
    const cellWidth = source.cellWidth as number;

    source.cellCount = cellCount;
    source.atlasWidth = cellWidth * cellCount;
    source.azimuthsDeg = Array.from({ length: cellCount }, (_, index) => (index * 360) / cellCount);
    expect(isTreeSpriteSheetSource(source)).toBe(true);

    // 정수로 반올림해 저장하면(예전 스크립트) 등간격 검사를 통과하지 못한다
    source.azimuthsDeg = Array.from({ length: cellCount }, (_, index) =>
      Math.round((index * 360) / cellCount),
    );
    expect(isTreeSpriteSheetSource(source)).toBe(false);
  });

  it('수종이 빠지거나 값이 잘못되면 null', () => {
    const missing = cloneJson();

    delete (missing.species as Record<string, unknown>)[TreeSpecies.PINE];
    expect(parseTreeSpriteCatalog(missing)).toBeNull();

    const badAtlas = cloneJson();

    getSpeciesSource(badAtlas, TreeSpecies.FIR).atlasWidth = 3000;
    expect(parseTreeSpriteCatalog(badAtlas)).toBeNull();

    const badAnchor = cloneJson();

    (getSpeciesSource(badAnchor, TreeSpecies.BROADLEAF).anchor as Record<string, unknown>).v = 1.5;
    expect(parseTreeSpriteCatalog(badAnchor)).toBeNull();

    const unevenAzimuths = cloneJson();

    getSpeciesSource(unevenAzimuths, TreeSpecies.PINE).azimuthsDeg = [0, 45, 90, 135, 180, 225, 270, 300];
    expect(parseTreeSpriteCatalog(unevenAzimuths)).toBeNull();

    const shortAzimuths = cloneJson();

    getSpeciesSource(shortAzimuths, TreeSpecies.PINE).azimuthsDeg = [0, 90, 180, 270];
    expect(parseTreeSpriteCatalog(shortAzimuths)).toBeNull();

    const badHeight = cloneJson();

    getSpeciesSource(badHeight, TreeSpecies.FIR).treeHeight = -1;
    expect(parseTreeSpriteCatalog(badHeight)).toBeNull();

    const badColor = cloneJson();

    (getSpeciesSource(badColor, TreeSpecies.FIR).leafColor as Record<string, unknown>).g = 300;
    expect(parseTreeSpriteCatalog(badColor)).toBeNull();

    const badImage = cloneJson();

    getSpeciesSource(badImage, TreeSpecies.FIR).image = '';
    expect(parseTreeSpriteCatalog(badImage)).toBeNull();

    expect(parseTreeSpriteCatalog('nope')).toBeNull();
    expect(parseTreeSpriteCatalog({ species: [] })).toBeNull();
  });
});
