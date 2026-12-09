import type { RasterDEMSourceSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';
import { BASE_MAP_ATTRIBUTION } from '@renderer/map/BaseMapLayers';
import { createBaseStyle } from '@renderer/map/MapStyle';
import { MapSourceId } from '@renderer/map/MapSourceId';
import { OFFLINE_BASE_TILE_URL, OFFLINE_DEM_TILE_URL, OFFLINE_GLYPHS_URL } from '@mobile/offline/OfflinePackProtocol';
import { OFFLINE_PACK_BASE_MAX_ZOOM } from '@mobile/util/OfflinePackTiles';

/** 스타일에서 지형을 빼므로 과장 값은 의미가 없다 (createBaseStyle 인자용 — 3D 과장은 setTerrain이 정한다) */
const FLAT_EXAGGERATION = 1;

/** 모바일에 없는 데스크탑 전용 기능의 소스 — 소스와 그 레이어를 뺀다 (탈출로 분석 F28·경사 분석 F29는 데스크탑·웹 전용) */
const DESKTOP_ONLY_SOURCE_IDS: ReadonlySet<string> = new Set([
  MapSourceId.ESCAPE_ROUTE,
  MapSourceId.STEEP_SECTIONS,
  MapSourceId.COMPARE_ROUTE,
]);

/** DEM 소스(음영기복·지형)의 타일 주소만 로컬 우선 프로토콜로 바꾼다 */
const toOfflineDemSource = (source: SourceSpecification | undefined): RasterDEMSourceSpecification | undefined =>
  source?.type === 'raster-dem' ? { ...source, tiles: [OFFLINE_DEM_TILE_URL] } : undefined;

/**
 * 모바일 계획 상세 지도 스타일: 데스크탑 기본 스타일(위성 + 음영기복 + 지명 + 경로 선 스타일)에서 3D 지형만 뺀 2D 스타일.
 * 지형 소스(DEM)·하늘은 남겨 두고, 3D 보기로 바꿀 때만 setTerrain으로 지형을 켠다 (docs/MobileSpec.md 15.3).
 * 데스크탑 전용 기능(탈출로·경사 분석)의 소스·레이어는 뺀다.
 * 기본 지도 벡터 타일·DEM(음영·지형)·글리프는 오프라인 팩 프로토콜(trailpack://)로 받는다 — 저장한 파일이 있으면 그것을,
 * 없으면 온라인일 때 원래 주소에서 (docs/MobileSpec.md 17.5). 데스크탑·웹 스타일(createBaseStyle)은 그대로다
 */
export const createMobileMapStyle = (): StyleSpecification => {
  const style = createBaseStyle(FLAT_EXAGGERATION);

  delete style.terrain;

  for (const sourceId of DESKTOP_ONLY_SOURCE_IDS) {
    delete style.sources[sourceId];
  }

  const terrainSource = toOfflineDemSource(style.sources[MapSourceId.DEM_TERRAIN]);
  const hillshadeSource = toOfflineDemSource(style.sources[MapSourceId.DEM_HILLSHADE]);

  return {
    ...style,
    glyphs: OFFLINE_GLYPHS_URL,
    sources: {
      ...style.sources,
      // TileJSON 주소(url) 대신 타일 주소를 직접 준다 — 프로토콜이 TileJSON의 템플릿을 한 번 받아 원래 주소를 만든다
      [MapSourceId.BASE_MAP]: {
        type: 'vector',
        tiles: [OFFLINE_BASE_TILE_URL],
        minzoom: 0,
        maxzoom: OFFLINE_PACK_BASE_MAX_ZOOM,
        attribution: BASE_MAP_ATTRIBUTION,
      },
      ...(terrainSource ? { [MapSourceId.DEM_TERRAIN]: terrainSource } : {}),
      ...(hillshadeSource ? { [MapSourceId.DEM_HILLSHADE]: hillshadeSource } : {}),
    },
    layers: style.layers.filter((layer) => !('source' in layer) || !DESKTOP_ONLY_SOURCE_IDS.has(layer.source)),
  };
};
