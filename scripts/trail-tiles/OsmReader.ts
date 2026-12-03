import { createOSMStream } from 'osm-pbf-parser-node';
import { parseOverpassResponse } from '../../src/shared/domain/overpass/OverpassParser';
import type { Poi } from '../../src/shared/model/Poi';
import type { Trail } from '../../src/shared/model/Trail';
import { isRecord } from '../../src/shared/util/TypeGuard';

export interface OsmTrailNetwork {
  trails: Trail[];
  pois: Poi[];
  /** pbf 헤더의 복제 시각 (ISO). 없으면 null */
  timestamp: string | null;
}

/** 등산로로 읽는 way의 highway 값 (Overpass 질의와 같다) */
const TRAIL_HIGHWAY_VALUES = new Set(['path', 'footway', 'track', 'steps']);

/** POI로 읽는 노드 태그 조건 (OverpassService buildQuery와 같다) */
const POI_TAG_VALUES: Record<string, Set<string>> = {
  natural: new Set(['peak', 'spring']),
  tourism: new Set(['alpine_hut', 'wilderness_hut', 'viewpoint', 'information']),
  amenity: new Set(['shelter', 'drinking_water', 'parking']),
};

/** pbf가 종류(node → way → relation)·id 순으로 정렬돼 있다는 헤더 표시. 있으면 필요한 부분만 읽고 멈춘다 */
const SORTED_FEATURE = 'Sort.Type_then_ID';

/** parseOverpassResponse에 한 번에 넘기는 원소 수 (Overpass 모양 원소를 한꺼번에 들고 있지 않게) */
const PARSE_BATCH_SIZE = 10_000;

const MILLISECONDS_PER_SECOND = 1000;

interface OsmHeader {
  timestamp: string | null;
  sorted: boolean;
}

interface TrailWay {
  id: number;
  refs: number[];
  tags: Record<string, string>;
}

interface OverpassWayElement {
  type: 'way';
  id: number;
  nodes: number[];
  geometry: ({ lat: number; lon: number } | null)[];
  tags: Record<string, string>;
}

interface OverpassNodeElement {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags: Record<string, string>;
}

const readStringTags = (value: unknown): Record<string, string> => {
  const tags: Record<string, string> = {};

  if (!isRecord(value)) {
    return tags;
  }

  for (const [key, tagValue] of Object.entries(value)) {
    if (typeof tagValue === 'string') {
      tags[key] = tagValue;
    }
  }

  return tags;
};

const readHeader = (item: Record<string, unknown>): OsmHeader => {
  const seconds = item.osmosis_replication_timestamp;
  const timestamp =
    typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
      ? new Date(seconds * MILLISECONDS_PER_SECOND).toISOString()
      : null;
  const features = item.optional_features;
  const sorted = Array.isArray(features) && features.includes(SORTED_FEATURE);

  return { timestamp, sorted };
};

const checkPoiTags = (tags: Record<string, string>): boolean =>
  Object.entries(POI_TAG_VALUES).some(([key, values]) => {
    const value = tags[key];

    return value !== undefined && values.has(value);
  });

/** 1차: 헤더와 등산로 way(태그·노드 참조)를 읽는다. 정렬된 파일이면 relation이 나오면 멈춘다 */
const readTrailWays = async (pbfPath: string): Promise<{ header: OsmHeader; ways: TrailWay[] }> => {
  let header: OsmHeader = { timestamp: null, sorted: false };
  const ways: TrailWay[] = [];
  const stream = createOSMStream(pbfPath, {
    withTags: { node: false, way: true, relation: false },
    withInfo: false,
  });

  for await (const item of stream) {
    if (!isRecord(item)) {
      continue;
    }

    if (item.type === undefined) {
      header = readHeader(item);
      continue;
    }

    if (item.type === 'relation' && header.sorted) {
      break;
    }

    if (item.type !== 'way' || typeof item.id !== 'number' || !Array.isArray(item.refs)) {
      continue;
    }

    const tags = readStringTags(item.tags);

    if (tags.highway !== undefined && TRAIL_HIGHWAY_VALUES.has(tags.highway)) {
      ways.push({ id: item.id, refs: item.refs as number[], tags });
    }
  }

  return { header, ways };
};

/** 2차: 등산로 노드 좌표와 POI 노드를 읽는다. 정렬된 파일이면 way가 나오면 멈춘다 */
const readNodes = async (
  pbfPath: string,
  sorted: boolean,
  slots: Map<number, number>,
): Promise<{ coordinates: Float64Array; filled: Uint8Array; poiNodes: OverpassNodeElement[] }> => {
  const coordinates = new Float64Array(slots.size * 2);
  const filled = new Uint8Array(slots.size);
  const poiNodes: OverpassNodeElement[] = [];
  const stream = createOSMStream(pbfPath, {
    withTags: { node: true, way: false, relation: false },
    withInfo: false,
  });

  for await (const item of stream) {
    if (!isRecord(item) || item.type === undefined) {
      continue;
    }

    if (item.type !== 'node') {
      if (sorted) {
        break;
      }

      continue;
    }

    const { id, lat, lon } = item;

    if (typeof id !== 'number' || typeof lat !== 'number' || typeof lon !== 'number') {
      continue;
    }

    const slot = slots.get(id);

    if (slot !== undefined) {
      coordinates[slot * 2] = lon;
      coordinates[slot * 2 + 1] = lat;
      filled[slot] = 1;
    }

    if (isRecord(item.tags)) {
      const tags = readStringTags(item.tags);

      if (checkPoiTags(tags)) {
        poiNodes.push({ type: 'node', id, lat, lon, tags });
      }
    }
  }

  return { coordinates, filled, poiNodes };
};

/**
 * OSM pbf에서 등산로(way highway ∈ path·footway·track·steps)와 POI 노드를 읽는다 (F17).
 * 읽은 원소를 Overpass `out geom` 모양으로 만들어 parseOverpassResponse로 변환하므로 접근 제한·이름·난이도·고도 규칙이 Overpass 경로와 같다
 */
export const readOsmTrailNetwork = async (pbfPath: string): Promise<OsmTrailNetwork> => {
  const { header, ways } = await readTrailWays(pbfPath);
  const slots = new Map<number, number>();

  for (const way of ways) {
    for (const ref of way.refs) {
      if (!slots.has(ref)) {
        slots.set(ref, slots.size);
      }
    }
  }

  const { coordinates, filled, poiNodes } = await readNodes(pbfPath, header.sorted, slots);
  const trails: Trail[] = [];
  const pois: Poi[] = [];

  const toWayElement = (way: TrailWay): OverpassWayElement => ({
    type: 'way',
    id: way.id,
    nodes: way.refs,
    // 좌표를 못 찾은 노드는 null — 파서가 건너뛴다 (Overpass와 같은 자리 맞춤)
    geometry: way.refs.map((ref) => {
      const slot = slots.get(ref) as number;

      return filled[slot] === 1
        ? { lat: coordinates[slot * 2 + 1] as number, lon: coordinates[slot * 2] as number }
        : null;
    }),
    tags: way.tags,
  });

  const parseBatch = (elements: (OverpassWayElement | OverpassNodeElement)[]): void => {
    const result = parseOverpassResponse({ elements });

    for (const trail of result.trails) {
      trails.push(trail);
    }

    for (const poi of result.pois) {
      pois.push(poi);
    }
  };

  for (let start = 0; start < ways.length; start += PARSE_BATCH_SIZE) {
    parseBatch(ways.slice(start, start + PARSE_BATCH_SIZE).map(toWayElement));
  }

  for (let start = 0; start < poiNodes.length; start += PARSE_BATCH_SIZE) {
    parseBatch(poiNodes.slice(start, start + PARSE_BATCH_SIZE));
  }

  return { trails, pois, timestamp: header.timestamp };
};
