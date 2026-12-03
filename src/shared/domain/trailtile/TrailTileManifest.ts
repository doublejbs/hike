import type { BoundingBox } from '../../model/BoundingBox';
import { isRecord } from '../../util/TypeGuard';
import { TRAIL_TILE_VERSION } from './TrailTileFormat';

/** 타일이 다루는 범위 (한국 주변). 요청 영역 중심이 이 밖이면 Overpass로 조회한다 */
export const TRAIL_TILE_COVERAGE: BoundingBox = { south: 33, west: 124.5, north: 38.7, east: 132 };

/** 타일 데이터 라이선스 (OSM 파생 DB) */
export const TRAIL_TILE_LICENSE = 'ODbL-1.0';

/** 타일 데이터 출처 표기 */
export const TRAIL_TILE_ATTRIBUTION = '© OpenStreetMap contributors, 산림청';

/** 산림청 등산로 자료 기준일 */
export const KFS_REFERENCE_DATE = '2016-12-31';

/** `trail-tiles/v1/manifest.json` (F17) */
export interface TrailTileManifest {
  version: 1;
  /** 생성 시각 (ISO). 칸 캐시 키에 들어간다 */
  builtAt: string;
  /** OSM 추출본 복제 시각 (ISO). 모르면 null */
  osmTimestamp: string | null;
  kfsReferenceDate: string;
  license: string;
  attribution: string;
  coverage: BoundingBox;
  /** 파일이 있는 칸 키 (정렬) */
  cells: string[];
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isBoundingBox = (value: unknown): value is BoundingBox =>
  isRecord(value) &&
  isFiniteNumber(value.south) &&
  isFiniteNumber(value.west) &&
  isFiniteNumber(value.north) &&
  isFiniteNumber(value.east);

/** 받은 값·캐시 값이 매니페스트 형식인지 확인한다 */
export const isTrailTileManifest = (value: unknown): value is TrailTileManifest =>
  isRecord(value) &&
  value.version === TRAIL_TILE_VERSION &&
  typeof value.builtAt === 'string' &&
  (value.osmTimestamp === null || typeof value.osmTimestamp === 'string') &&
  typeof value.kfsReferenceDate === 'string' &&
  typeof value.license === 'string' &&
  typeof value.attribution === 'string' &&
  isBoundingBox(value.coverage) &&
  Array.isArray(value.cells) &&
  value.cells.every((cell) => typeof cell === 'string');
