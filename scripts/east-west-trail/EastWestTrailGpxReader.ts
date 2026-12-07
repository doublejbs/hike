import { strFromU8, unzipSync } from 'fflate';
import type { GeoPoint } from '../../src/shared/model/GeoPoint';

const GPX_EXTENSION = '.gpx';
const MAX_LONGITUDE = 180;
const MAX_LATITUDE = 90;

/** 점 목록을 담는 컨테이너 태그와 그 안의 점 태그 */
const POINT_CONTAINERS: ReadonlyArray<{ container: string; point: string }> = [
  { container: 'trkseg', point: 'trkpt' },
  { container: 'rte', point: 'rtept' },
];

const readAttribute = (attributes: string, name: string): number => {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  const raw = match?.[1] ?? match?.[2];

  return raw === undefined || raw.trim() === '' ? Number.NaN : Number(raw);
};

const readPoint = (attributes: string): GeoPoint | null => {
  const lat = readAttribute(attributes, 'lat');
  const lng = readAttribute(attributes, 'lon');

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > MAX_LATITUDE ||
    Math.abs(lng) > MAX_LONGITUDE
  ) {
    return null;
  }

  return { lng, lat };
};

const readContainerPoints = (body: string, pointTag: string): GeoPoint[] => {
  const points: GeoPoint[] = [];
  const pattern = new RegExp(`<${pointTag}\\b([^>]*?)/?>`, 'g');

  for (const match of body.matchAll(pattern)) {
    const point = readPoint(match[1] ?? '');

    if (point) {
      points.push(point);
    }
  }

  return points;
};

/**
 * GPX의 모든 `<trkseg>`(그리고 `<rte>`)를 조각별 점 목록으로 읽는다. 고도는 버리고, 경위도 범위를 벗어난 점은 뺀다.
 * 점이 하나도 남지 않은 조각은 결과에서 뺀다
 */
export const readGpxSegments = (xml: string): GeoPoint[][] => {
  const segments: GeoPoint[][] = [];

  for (const { container, point } of POINT_CONTAINERS) {
    const pattern = new RegExp(`<${container}(?:\\s[^>]*)?>([\\s\\S]*?)</${container}>`, 'g');

    for (const match of xml.matchAll(pattern)) {
      const points = readContainerPoints(match[1] ?? '', point);

      if (points.length > 0) {
        segments.push(points);
      }
    }
  }

  return segments;
};

/** zip 안의 `.gpx` 하나를 문자열로 꺼낸다. 파일 이름 인코딩은 보지 않고 확장자만 본다 (0개이거나 2개 이상이면 실패) */
export const extractGpxFromZip = (bytes: Uint8Array): string => {
  const entries = Object.values(
    unzipSync(bytes, {
      filter: (file) => file.name.toLowerCase().endsWith(GPX_EXTENSION),
    }),
  );

  if (entries.length !== 1) {
    throw new Error(`zip 안에 .gpx 파일이 하나여야 합니다 (찾은 수: ${entries.length}).`);
  }

  return strFromU8(entries[0]!);
};
