import treeSpritesJson from '@renderer/assets/trees/TreeSprites.json';
import broadleafUrl from '@renderer/assets/trees/Broadleaf.png';
import firUrl from '@renderer/assets/trees/Fir.png';
import pineUrl from '@renderer/assets/trees/Pine.png';
import { TreeSpecies } from '@renderer/model/TreeSpecies';
import type { TreeSpriteCatalog } from '@renderer/util/TreeSpriteCatalog';
import { parseTreeSpriteCatalog } from '@renderer/util/TreeSpriteCatalog';

/** 번들된 아틀라스 이미지 (Vite가 assets/로 내보내는 같은 출처 URL → CSP img-src 'self') */
const ATLAS_URLS: Record<TreeSpecies, string> = {
  [TreeSpecies.BROADLEAF]: broadleafUrl,
  [TreeSpecies.FIR]: firUrl,
  [TreeSpecies.PINE]: pineUrl,
};

export type TreeSpriteImages = Record<TreeSpecies, HTMLImageElement>;

/** TreeSprites.json 메타데이터. 형태가 맞지 않으면 null (스프라이트를 쓰지 않고 도형 나무로 대체) */
export const TREE_SPRITE_CATALOG: TreeSpriteCatalog | null = parseTreeSpriteCatalog(treeSpritesJson);

/** 이미지는 CPU 쪽 자원이라 WebGL 컨텍스트가 바뀌어도 다시 받지 않는다 (실패하면 다음 호출에 다시 시도) */
let imagesRequest: Promise<TreeSpriteImages> | null = null;

/**
 * 출처가 달라 오염(tainted)된 이미지는 WebGL 업로드에서 SecurityError가 나는데 three는 이를 로그만 남기고 삼켜
 * 나무가 조용히 사라진다. 1픽셀을 읽어 보아 미리 실패시키고 도형 나무로 대체되게 한다.
 */
const assertPixelsReadable = (image: HTMLImageElement): void => {
  const context = new OffscreenCanvas(1, 1).getContext('2d');

  if (!context) {
    throw new Error('나무 아틀라스 픽셀을 확인할 수 없습니다.');
  }

  context.drawImage(image, 0, 0, 1, 1);
  context.getImageData(0, 0, 1, 1);
};

const loadImage = async (url: string, width: number, height: number): Promise<HTMLImageElement> => {
  const image = new Image();

  image.decoding = 'async';
  image.src = url;
  await image.decode();

  if (image.naturalWidth !== width || image.naturalHeight !== height) {
    throw new Error(
      `나무 아틀라스 크기가 메타데이터와 다릅니다 (${image.naturalWidth}×${image.naturalHeight}).`,
    );
  }

  assertPixelsReadable(image);

  return image;
};

const requestImages = async (catalog: TreeSpriteCatalog): Promise<TreeSpriteImages> => {
  const load = (species: TreeSpecies) =>
    loadImage(ATLAS_URLS[species], catalog[species].atlasWidth, catalog[species].atlasHeight);
  const [broadleaf, fir, pine] = await Promise.all([
    load(TreeSpecies.BROADLEAF),
    load(TreeSpecies.FIR),
    load(TreeSpecies.PINE),
  ]);

  return { [TreeSpecies.BROADLEAF]: broadleaf, [TreeSpecies.FIR]: fir, [TreeSpecies.PINE]: pine };
};

/** 수종별 아틀라스 이미지를 디코드해 돌려준다. 메타데이터가 잘못됐거나 하나라도 실패하면 reject */
export const loadTreeSpriteImages = async (): Promise<TreeSpriteImages> => {
  const catalog = TREE_SPRITE_CATALOG;

  if (!catalog) {
    throw new Error('나무 스프라이트 메타데이터(TreeSprites.json) 형식이 올바르지 않습니다.');
  }

  imagesRequest ??= requestImages(catalog);

  try {
    return await imagesRequest;
  } catch (error) {
    imagesRequest = null;
    throw error;
  }
};
