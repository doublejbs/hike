import type { Map as MaplibreMap } from 'maplibre-gl';
import { PoiKind } from '@shared/model/PoiKind';
import { OBJECT_TYPE_META, POI_OBJECT_TYPE } from '@renderer/data/ObjectCatalog';
import { ObjectType } from '@renderer/model/ObjectType';
import { ICON_PATHS } from '@renderer/ui/icon/IconPaths';

const PIXEL_RATIO = 2;
/** 배지 한 변 (CSS px) */
const BADGE_SIZE = 18;
const GLYPH_SIZE = 12;
const IMAGE_PREFIX = 'poi-';
/** 배지 테두리 안쪽 여백 (CSS px) */
const BADGE_INSET = 1.5;
/** 아이콘 경로가 정의된 좌표계 한 변 (IconPaths 기준) */
const ICON_VIEWBOX_SIZE = 16;
/** 아이콘 좌표계 기준 글리프 선 두께 */
const GLYPH_STROKE_WIDTH = 1.6;
const BADGE_FILL_COLOR = 'rgba(17, 20, 24, 0.92)';

/** 단일 현장 사진 핀 이미지 id */
export const PHOTO_IMAGE_ID = 'photo-badge';

export const toPoiImageId = (kind: PoiKind): string => `${IMAGE_PREFIX}${kind}`;

/** UI 아이콘과 같은 경로로 배지 이미지를 그린다 (패널 배경 + 타입색 헤어라인 + 글리프) */
const drawBadge = (type: ObjectType): ImageData | null => {
  const size = BADGE_SIZE * PIXEL_RATIO;
  const canvas = document.createElement('canvas');

  canvas.width = size;
  canvas.height = size;

  const context = canvas.getContext('2d');

  if (!context) {
    return null;
  }

  const meta = OBJECT_TYPE_META[type];
  const inset = BADGE_INSET * PIXEL_RATIO;

  context.fillStyle = BADGE_FILL_COLOR;
  context.fillRect(inset, inset, size - inset * 2, size - inset * 2);
  context.strokeStyle = meta.color;
  context.lineWidth = PIXEL_RATIO;
  context.strokeRect(inset, inset, size - inset * 2, size - inset * 2);

  const scale = (GLYPH_SIZE * PIXEL_RATIO) / ICON_VIEWBOX_SIZE;
  const offset = (size - GLYPH_SIZE * PIXEL_RATIO) / 2;

  context.save();
  context.translate(offset, offset);
  context.scale(scale, scale);
  context.lineWidth = GLYPH_STROKE_WIDTH;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = meta.color;
  context.fillStyle = meta.color;
  ICON_PATHS[meta.icon].forEach((stroke) => {
    const path = new Path2D(stroke.d);

    if (stroke.fill) {
      context.fill(path);
    } else {
      context.stroke(path);
    }
  });
  context.restore();

  return context.getImageData(0, 0, size, size);
};

/** 지도에 등록하는 배지 이미지 id → 객체 타입 */
const BADGE_IMAGES = new Map<string, ObjectType>([
  ...Object.values(PoiKind).map((kind): [string, ObjectType] => [toPoiImageId(kind), POI_OBJECT_TYPE[kind]]),
  [PHOTO_IMAGE_ID, ObjectType.PHOTO],
]);

const addBadgeImage = (map: MaplibreMap, id: string, type: ObjectType): void => {
  if (map.hasImage(id)) {
    return;
  }

  const image = drawBadge(type);

  if (image) {
    map.addImage(id, image, { pixelRatio: PIXEL_RATIO });
  }
};

/**
 * 모든 POI·사진 배지를 미리 등록한다. 스타일 로드 후, 소스에 데이터를 넣기 전에 호출해야 한다.
 * (styleimagemissing은 타일의 이미지 응답이 만들어진 뒤에 발생하므로 그때 추가하면 첫 로드에 늦는다)
 */
export const addBadgeImages = (map: MaplibreMap): void => {
  BADGE_IMAGES.forEach((type, id) => addBadgeImage(map, id, type));
};

/** 예외적으로 빠진 배지 이미지를 보충한다 (styleimagemissing) */
export const installBadgeImages = (map: MaplibreMap): (() => void) => {
  const handleMissing = (event: { id: string }) => {
    const type = BADGE_IMAGES.get(event.id);

    if (type) {
      addBadgeImage(map, event.id, type);
    }
  };

  map.on('styleimagemissing', handleMissing);

  return () => {
    map.off('styleimagemissing', handleMissing);
  };
};
