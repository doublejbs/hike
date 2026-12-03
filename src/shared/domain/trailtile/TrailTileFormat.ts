import type { BoundingBox } from '../../model/BoundingBox';
import type { GeoPoint } from '../../model/GeoPoint';
import type { Poi } from '../../model/Poi';
import { PoiKind } from '../../model/PoiKind';
import { SacScale } from '../../model/SacScale';
import type { Trail } from '../../model/Trail';
import { TrailKind } from '../../model/TrailKind';
import { isRecord } from '../../util/TypeGuard';

/** 등산로 타일 형식 버전 (F17) */
export const TRAIL_TILE_VERSION = 1;

/** 타일 칸 한 변의 크기 (도) */
export const TRAIL_TILE_CELL_DEGREES = 0.1;

/** 좌표에서 만든 산림청 노드 id의 접두사 */
const KFS_NODE_ID_PREFIX = 'kfs:';

/** 인코딩된 노드 id 0 = "좌표에서 만든다" (deriveKfsNodeId) */
const DERIVED_NODE_ID = 0;

const COORDINATE_FACTOR = 1e6;
const CELL_FACTOR = 1 / TRAIL_TILE_CELL_DEGREES;
const OSM_NODE_ID_PATTERN = /^\d+$/;

const TRAIL_KIND_VALUES = new Set<string>(Object.values(TrailKind));
const SAC_SCALE_VALUES = new Set<string>(Object.values(SacScale));
const POI_KIND_VALUES = new Set<string>(Object.values(PoiKind));

/** 타일 안 등산로 하나 */
export interface EncodedTrail {
  /** Trail.id */
  i: string;
  /** TrailKind */
  k: string;
  /** 이름 */
  n?: string;
  /** SacScale */
  s?: string;
  /** [경도, 위도, 경도, 위도, …] */
  c: number[];
  /** 점마다 노드 id. 양의 정수 = OSM 노드, 0 = 좌표에서 만든다 */
  d: number[];
}

/** 타일 안 POI 하나 */
export interface EncodedPoi {
  /** Poi.id */
  i: string;
  /** PoiKind */
  k: string;
  /** 이름 */
  n?: string;
  /** 고도 (m) */
  e?: number;
  /** [경도, 위도] */
  c: number[];
}

/** 칸 파일 하나 (`<칸 키>.json`) */
export interface EncodedTrailTile {
  v: number;
  /** 이 칸을 만든 빌드의 builtAt (매니페스트와 같은 값) */
  b: string;
  t: EncodedTrail[];
  p: EncodedPoi[];
}

export interface TrailTileContent {
  trails: Trail[];
  pois: Poi[];
}

/** 인코딩 입력·디코딩 결과: 등산로·POI와 그 칸을 만든 빌드의 builtAt */
export interface TrailTileData extends TrailTileContent {
  builtAt: string;
}

/** 타일에 저장하는 좌표 반올림 (소수 6자리). 생성 스크립트의 칸 배정도 이 값을 쓴다 */
export const roundTrailTileCoordinate = (value: number): number =>
  Math.round(value * COORDINATE_FACTOR) / COORDINATE_FACTOR;

/** 0.1° 격자 칸 번호 floor(도×10). 칸 키·생성 스크립트의 격자 순회가 같은 규칙을 쓴다 */
export const toTrailTileCellIndex = (degrees: number): number => Math.floor(degrees * CELL_FACTOR);

/** 칸 번호로 칸 키 `<경도 칸>_<위도 칸>`을 만든다 */
export const formatTrailTileCellKey = (lngIndex: number, latIndex: number): string => `${lngIndex}_${latIndex}`;

/** 0.1° 격자 칸 키 `<floor(경도×10)>_<floor(위도×10)>` */
export const toTrailTileCellKey = (lng: number, lat: number): string =>
  formatTrailTileCellKey(toTrailTileCellIndex(lng), toTrailTileCellIndex(lat));

/** 영역과 겹치는 칸 키 (경계 포함). 남→북, 같은 줄에서는 서→동 순 */
export const listTrailTileCellKeys = (bounds: BoundingBox): string[] => {
  const keys: string[] = [];
  const westIndex = toTrailTileCellIndex(bounds.west);
  const eastIndex = toTrailTileCellIndex(bounds.east);
  const southIndex = toTrailTileCellIndex(bounds.south);
  const northIndex = toTrailTileCellIndex(bounds.north);

  for (let latIndex = southIndex; latIndex <= northIndex; latIndex += 1) {
    for (let lngIndex = westIndex; lngIndex <= eastIndex; lngIndex += 1) {
      keys.push(formatTrailTileCellKey(lngIndex, latIndex));
    }
  }

  return keys;
};

/** 산림청 점의 노드 id: `kfs:<위도 소수 6자리>,<경도 소수 6자리>`. 같은 좌표면 같은 id라 교차점이 된다 */
export const deriveKfsNodeId = (point: GeoPoint): string =>
  `${KFS_NODE_ID_PREFIX}${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;

const encodeNodeId = (nodeId: string): number => {
  if (nodeId.startsWith(KFS_NODE_ID_PREFIX)) {
    return DERIVED_NODE_ID;
  }

  if (OSM_NODE_ID_PATTERN.test(nodeId)) {
    return Number(nodeId);
  }

  throw new Error(`타일에 넣을 수 없는 노드 id: ${nodeId}`);
};

const encodeTrail = (trail: Trail): EncodedTrail => {
  if (trail.points.length !== trail.nodeIds.length) {
    throw new Error(`좌표·노드 수가 다른 등산로: ${trail.id}`);
  }

  const encoded: EncodedTrail = {
    i: trail.id,
    k: trail.kind,
    c: trail.points.flatMap((point) => [roundTrailTileCoordinate(point.lng), roundTrailTileCoordinate(point.lat)]),
    d: trail.nodeIds.map(encodeNodeId),
  };

  if (trail.name !== undefined) {
    encoded.n = trail.name;
  }

  if (trail.sacScale !== undefined) {
    encoded.s = trail.sacScale;
  }

  return encoded;
};

const encodePoi = (poi: Poi): EncodedPoi => {
  const encoded: EncodedPoi = {
    i: poi.id,
    k: poi.kind,
    c: [roundTrailTileCoordinate(poi.point.lng), roundTrailTileCoordinate(poi.point.lat)],
  };

  if (poi.name !== undefined) {
    encoded.n = poi.name;
  }

  if (poi.elevation !== undefined) {
    encoded.e = poi.elevation;
  }

  return encoded;
};

/** 등산로·POI를 칸 파일 형식으로 만든다 (좌표 소수 6자리) */
export const encodeTrailTile = ({ trails, pois, builtAt }: TrailTileData): EncodedTrailTile => ({
  v: TRAIL_TILE_VERSION,
  b: builtAt,
  t: trails.map(encodeTrail),
  p: pois.map(encodePoi),
});

/** 버전·배열 모양만 보는 가벼운 검사 (캐시 guard용). 원소 검증은 decodeTrailTile이 한다 */
export const isEncodedTrailTileShape = (value: unknown): value is EncodedTrailTile =>
  isRecord(value) &&
  value.v === TRAIL_TILE_VERSION &&
  typeof value.b === 'string' &&
  Array.isArray(value.t) &&
  Array.isArray(value.p);

const failDecode = (reason: string): never => {
  throw new Error(`등산로 타일 형식 오류: ${reason}`);
};

const readOptionalString = (value: unknown, field: string): string | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== 'string') {
    return failDecode(`${field}가 문자열이 아님`);
  }

  return value;
};

const readEnumValue = (value: unknown, values: Set<string>, field: string): string => {
  if (typeof value !== 'string' || !values.has(value)) {
    return failDecode(`${field} 값이 허용 목록 밖`);
  }

  return value;
};

const readPoints = (value: unknown): GeoPoint[] => {
  if (!Array.isArray(value) || value.length % 2 !== 0) {
    return failDecode('좌표 배열');
  }

  const points: GeoPoint[] = [];

  for (let index = 0; index < value.length; index += 2) {
    const lng: unknown = value[index];
    const lat: unknown = value[index + 1];

    if (
      typeof lng !== 'number' ||
      typeof lat !== 'number' ||
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      lng < -180 ||
      lng > 180 ||
      lat < -90 ||
      lat > 90
    ) {
      return failDecode('좌표 범위');
    }

    points.push({ lng, lat });
  }

  return points;
};

const decodeNodeId = (value: unknown, point: GeoPoint): string => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return failDecode('노드 id');
  }

  return value === DERIVED_NODE_ID ? deriveKfsNodeId(point) : String(value);
};

const decodeTrail = (value: unknown): Trail => {
  if (!isRecord(value) || typeof value.i !== 'string') {
    return failDecode('등산로 항목');
  }

  const kind = readEnumValue(value.k, TRAIL_KIND_VALUES, '등산로 종류') as TrailKind;
  const name = readOptionalString(value.n, '등산로 이름');
  const sacScale =
    value.s === undefined ? undefined : (readEnumValue(value.s, SAC_SCALE_VALUES, '난이도') as SacScale);
  const points = readPoints(value.c);

  if (points.length < 2) {
    return failDecode('등산로 점이 2개 미만');
  }

  if (!Array.isArray(value.d) || value.d.length !== points.length) {
    return failDecode('좌표·노드 수 불일치');
  }

  const nodeIds = points.map((point, index): string => decodeNodeId((value.d as unknown[])[index], point));
  const trail: Trail = { id: value.i, kind, points, nodeIds };

  if (name !== undefined) {
    trail.name = name;
  }

  if (sacScale !== undefined) {
    trail.sacScale = sacScale;
  }

  return trail;
};

const decodePoi = (value: unknown): Poi => {
  if (!isRecord(value) || typeof value.i !== 'string') {
    return failDecode('POI 항목');
  }

  const kind = readEnumValue(value.k, POI_KIND_VALUES, 'POI 종류') as PoiKind;
  const name = readOptionalString(value.n, 'POI 이름');
  const points = readPoints(value.c);
  const [point] = points;

  if (points.length !== 1 || point === undefined) {
    return failDecode('POI 좌표 길이');
  }

  if (value.e !== undefined && (typeof value.e !== 'number' || !Number.isFinite(value.e))) {
    return failDecode('POI 고도');
  }

  const poi: Poi = { id: value.i, kind, point };

  if (name !== undefined) {
    poi.name = name;
  }

  if (typeof value.e === 'number') {
    poi.elevation = value.e;
  }

  return poi;
};

/** 칸 파일을 등산로·POI로 바꾼다. 형식이 하나라도 틀리면 타일 전체를 거부하고 던진다 */
export const decodeTrailTile = (json: unknown): TrailTileData => {
  if (!isRecord(json)) {
    return failDecode('객체가 아님');
  }

  if (json.v !== TRAIL_TILE_VERSION) {
    return failDecode('버전');
  }

  if (typeof json.b !== 'string' || json.b === '') {
    return failDecode('빌드 시각');
  }

  if (!Array.isArray(json.t) || !Array.isArray(json.p)) {
    return failDecode('배열이 아님');
  }

  return {
    trails: json.t.map(decodeTrail),
    pois: json.p.map(decodePoi),
    builtAt: json.b,
  };
};
