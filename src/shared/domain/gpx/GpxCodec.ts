import type { ElevatedPoint, GeoPoint } from '../../model/GeoPoint';
import type { RoutePlan } from '../../model/RoutePlan';

interface ParsedGpx {
  name: string;
  waypoints: GeoPoint[];
  path: ElevatedPoint[];
}

const GPX_CREATOR = 'Trail Studio';

const GPX_NAMESPACE = 'http://www.topografix.com/GPX/1/1';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

const escapeXml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const unescapeXml = (text: string): string =>
  text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (entity: string, body: string) => {
      if (body.startsWith('#x') || body.startsWith('#X')) {
        return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
      }

      if (body.startsWith('#')) {
        return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
      }

      return NAMED_ENTITIES[body] ?? entity;
    });

/** 직렬화한 GPX 문서를 만든다 (GPX 1.1) */
export const serializeGpx = (plan: RoutePlan): string => {
  const name = escapeXml(plan.name);
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<gpx version="1.1" creator="${GPX_CREATOR}" xmlns="${GPX_NAMESPACE}">`,
    '  <metadata>',
    `    <name>${name}</name>`,
    '  </metadata>',
  ];

  plan.waypoints.forEach((waypoint) => {
    lines.push(`  <wpt lat="${waypoint.lat}" lon="${waypoint.lng}"></wpt>`);
  });

  lines.push('  <trk>', `    <name>${name}</name>`, '    <trkseg>');

  plan.path.forEach((point) => {
    lines.push(`      <trkpt lat="${point.lat}" lon="${point.lng}"><ele>${point.elevation}</ele></trkpt>`);
  });

  lines.push('    </trkseg>', '  </trk>', '</gpx>');

  return `${lines.join('\n')}\n`;
};

const stripComments = (xml: string): string => xml.replace(/<!--[\s\S]*?-->/g, '');

const readAttribute = (attributes: string, name: string): string | undefined => {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attributes);

  if (!match) {
    return undefined;
  }

  return match[2] ?? match[3];
};

const readElementText = (body: string, tag: string): string | undefined => {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(body);

  return match?.[1] === undefined ? undefined : unescapeXml(match[1]).trim();
};

interface RawPoint {
  lat: number;
  lng: number;
  body: string;
}

const readPoints = (xml: string, tag: string): RawPoint[] => {
  const pattern = new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g');
  const points: RawPoint[] = [];

  for (const match of xml.matchAll(pattern)) {
    const attributes = match[1] ?? '';
    const lat = Number.parseFloat(readAttribute(attributes, 'lat') ?? '');
    const lng = Number.parseFloat(readAttribute(attributes, 'lon') ?? '');

    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      points.push({ lat, lng, body: match[2] ?? '' });
    }
  }

  return points;
};

const toElevatedPoint = ({ lat, lng, body }: RawPoint): ElevatedPoint => {
  const elevation = Number.parseFloat(readElementText(body, 'ele') ?? '');

  return { lng, lat, elevation: Number.isFinite(elevation) ? elevation : 0 };
};

const readDocumentName = (xml: string): string => {
  for (const container of ['metadata', 'trk', 'rte']) {
    const section = new RegExp(`<${container}(?:\\s[^>]*)?>([\\s\\S]*?)</${container}>`).exec(xml)?.[1];

    if (section === undefined) {
      continue;
    }

    // 트랙·루트 안의 포인트 이름이 아니라 컨테이너 자체의 이름만 읽는다
    const ownSection = section.replace(/<(trkseg|trkpt|rtept)\b[\s\S]*?(?:\/>|<\/\1>)/g, '');
    const name = readElementText(ownSection, 'name');

    if (name) {
      return name;
    }
  }

  return '';
};

/** GPX 문서를 읽는다. DOMParser 없이 동작하며 포인트가 없으면 에러를 던진다 */
export const parseGpx = (xml: string): ParsedGpx => {
  const source = stripComments(xml);
  const trackPoints = readPoints(source, 'trkpt');
  const rawPath = trackPoints.length > 0 ? trackPoints : readPoints(source, 'rtept');

  if (rawPath.length === 0) {
    throw new Error('GPX 파일에서 트랙 또는 루트 포인트를 찾을 수 없습니다.');
  }

  return {
    name: readDocumentName(source),
    waypoints: readPoints(source, 'wpt').map(({ lat, lng }) => ({ lng, lat })),
    path: rawPath.map(toElevatedPoint),
  };
};
