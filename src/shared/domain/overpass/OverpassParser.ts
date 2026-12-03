import type { GeoPoint } from '../../model/GeoPoint';
import type { Poi } from '../../model/Poi';
import { PoiKind } from '../../model/PoiKind';
import { SacScale } from '../../model/SacScale';
import type { Trail } from '../../model/Trail';
import { TrailKind } from '../../model/TrailKind';
import { isRecord } from '../../util/TypeGuard';

interface OverpassParseResult {
  trails: Trail[];
  pois: Poi[];
}

type Tags = Record<string, string>;

/** 등산로로 취급하지 않는 access 값 */
const BLOCKED_ACCESS_VALUES = new Set(['private', 'no']);

const TRAIL_KIND_VALUES = new Set<string>(Object.values(TrailKind));
const SAC_SCALE_VALUES = new Set<string>(Object.values(SacScale));


const readTags = (value: unknown): Tags => {
  const tags: Tags = {};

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

const readName = (tags: Tags): string | undefined => tags.name ?? tags['name:ko'] ?? tags['name:en'];

const readPoint = (value: unknown): GeoPoint | null => {
  if (!isRecord(value)) {
    return null;
  }

  const { lat, lon } = value;

  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }

  return { lng: lon, lat };
};

const readPoiKind = (tags: Tags): PoiKind | null => {
  if (tags.natural === 'peak') {
    return PoiKind.PEAK;
  }

  if (tags.tourism === 'alpine_hut' || tags.tourism === 'wilderness_hut') {
    return PoiKind.HUT;
  }

  if (tags.amenity === 'shelter') {
    return PoiKind.SHELTER;
  }

  if (tags.natural === 'spring' || tags.amenity === 'drinking_water') {
    return PoiKind.SPRING;
  }

  if (tags.tourism === 'viewpoint') {
    return PoiKind.VIEWPOINT;
  }

  if (tags.amenity === 'parking') {
    return PoiKind.PARKING;
  }

  if (tags.tourism === 'information') {
    return PoiKind.INFORMATION;
  }

  return null;
};

const parseWay = (element: Record<string, unknown>): Trail | null => {
  const tags = readTags(element.tags);
  const highway = tags.highway;

  if (!highway || !TRAIL_KIND_VALUES.has(highway)) {
    return null;
  }

  if (tags.access && BLOCKED_ACCESS_VALUES.has(tags.access)) {
    return null;
  }

  const { nodes, geometry } = element;

  if (!Array.isArray(nodes) || !Array.isArray(geometry)) {
    return null;
  }

  const points: GeoPoint[] = [];
  const nodeIds: string[] = [];
  const count = Math.min(nodes.length, geometry.length);

  for (let i = 0; i < count; i += 1) {
    const nodeId: unknown = nodes[i];
    const point = readPoint(geometry[i]);

    if (point && (typeof nodeId === 'number' || typeof nodeId === 'string')) {
      points.push(point);
      nodeIds.push(String(nodeId));
    }
  }

  if (points.length < 2) {
    return null;
  }

  const trail: Trail = { id: `way/${String(element.id)}`, kind: highway as TrailKind, points, nodeIds };
  const name = readName(tags);

  if (name !== undefined) {
    trail.name = name;
  }

  if (tags.sac_scale && SAC_SCALE_VALUES.has(tags.sac_scale)) {
    trail.sacScale = tags.sac_scale as SacScale;
  }

  return trail;
};

const parseNode = (element: Record<string, unknown>): Poi | null => {
  const tags = readTags(element.tags);
  const kind = readPoiKind(tags);
  const point = readPoint(element);

  if (!kind || !point) {
    return null;
  }

  const poi: Poi = { id: `node/${String(element.id)}`, kind, point };
  const name = readName(tags);

  if (name !== undefined) {
    poi.name = name;
  }

  if (tags.ele !== undefined) {
    const elevation = Number.parseFloat(tags.ele);

    if (Number.isFinite(elevation)) {
      poi.elevation = elevation;
    }
  }

  return poi;
};

/** Overpass `out geom` 응답을 등산로·POI로 변환한다. 형식이 잘못되면 빈 결과를 돌려준다 */
export const parseOverpassResponse = (json: unknown): OverpassParseResult => {
  const result: OverpassParseResult = { trails: [], pois: [] };

  if (!isRecord(json) || !Array.isArray(json.elements)) {
    return result;
  }

  for (const element of json.elements as unknown[]) {
    if (!isRecord(element)) {
      continue;
    }

    if (element.type === 'way') {
      const trail = parseWay(element);

      if (trail) {
        result.trails.push(trail);
      }
    } else if (element.type === 'node') {
      const poi = parseNode(element);

      if (poi) {
        result.pois.push(poi);
      }
    }
  }

  return result;
};
