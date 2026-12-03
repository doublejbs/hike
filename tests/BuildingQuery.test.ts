import { describe, expect, it } from 'vitest';
import { computeDistanceToPath } from '@shared/domain/geo/GeoMath';
import {
  BUILDING_PATH_TOLERANCE_METERS,
  MAX_BUILDING_QUERY_POINTS,
  buildBuildingQuery,
  formatBuildingPathKey,
  prepareBuildingPath,
} from '@shared/domain/overpass/BuildingQuery';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { validateBuildingPath } from '@shared/validation/InputValidator';

const METERS_PER_DEGREE = 111_195;

/** 20 m 간격으로 굽이치는 경로 */
const buildWindingPath = (count: number): GeoPoint[] => {
  const points: GeoPoint[] = [];
  let lng = 127.01;
  let lat = 37.52;
  let heading = 0;

  for (let k = 0; k < count; k += 1) {
    points.push({ lng, lat });
    heading += Math.sin(k / 6) * 0.5;
    lat += (20 * Math.cos(heading)) / METERS_PER_DEGREE;
    lng += (20 * Math.sin(heading)) / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180));
  }

  return points;
};

describe('BuildingQuery', () => {
  it('경로를 단순화·반올림하고 점 수 상한을 지킨다', () => {
    const path = buildWindingPath(20_000);
    const prepared = prepareBuildingPath(path);

    expect(prepared.length).toBeGreaterThanOrEqual(2);
    expect(prepared.length).toBeLessThanOrEqual(MAX_BUILDING_QUERY_POINTS);

    for (const point of prepared) {
      expect(Math.abs(point.lng * 1e5 - Math.round(point.lng * 1e5))).toBeLessThan(1e-6);
      expect(Math.abs(point.lat * 1e5 - Math.round(point.lat * 1e5))).toBeLessThan(1e-6);
    }
  });

  it('짧은 경로는 허용 오차(+반올림 오차) 안에서 원 경로를 따른다', () => {
    const path = buildWindingPath(800);
    const prepared = prepareBuildingPath(path);

    expect(prepared.length).toBeLessThan(path.length);

    for (const point of path) {
      expect(computeDistanceToPath(point, prepared)).toBeLessThanOrEqual(BUILDING_PATH_TOLERANCE_METERS + 1.5);
    }
  });

  it('폴리라인 버퍼(around) 질의를 고정 소수 자릿수로 만든다', () => {
    const query = buildBuildingQuery(
      [
        { lng: 127.000001, lat: 37.5 },
        { lng: 127.01, lat: 37.512345678 },
      ],
      { radiusMeters: 300, maxCount: 3000, timeoutSeconds: 25 },
    );

    expect(query).toBe(
      [
        '[out:json][timeout:25];',
        'way["building"]["building"!="no"](around:300,37.50000,127.00000,37.51235,127.01000);',
        'out geom qt 3000;',
      ].join('\n'),
    );
  });

  it('유한하지 않은 좌표나 두 점 미만 경로는 질의를 만들지 않는다', () => {
    const options = { radiusMeters: 300, maxCount: 3000, timeoutSeconds: 25 };

    expect(() => buildBuildingQuery([{ lng: 127, lat: 37 }], options)).toThrow();
    expect(() =>
      buildBuildingQuery(
        [
          { lng: Number.NaN, lat: 37 },
          { lng: 127, lat: 37 },
        ],
        options,
      ),
    ).toThrow();
  });

  it('같은 경로는 같은 캐시 키, 다른 경로는 다른 캐시 키다', () => {
    const path = prepareBuildingPath(buildWindingPath(500));
    const other = prepareBuildingPath(buildWindingPath(501));

    expect(formatBuildingPathKey(path)).toBe(formatBuildingPathKey(prepareBuildingPath(buildWindingPath(500))));
    expect(formatBuildingPathKey(path)).not.toBe(formatBuildingPathKey(other));
  });
});

describe('validateBuildingPath', () => {
  it('2점 이상의 유효한 좌표 배열만 받고 알려진 필드만 복사한다', () => {
    const result = validateBuildingPath([
      { lng: 127, lat: 37, extra: 1 },
      { lng: 127.1, lat: 37.1 },
    ]);

    expect(result).toEqual([
      { lng: 127, lat: 37 },
      { lng: 127.1, lat: 37.1 },
    ]);
  });

  it('배열이 아니거나 점이 부족하거나 많거나 좌표가 잘못되면 거부한다', () => {
    expect(() => validateBuildingPath('x')).toThrow();
    expect(() => validateBuildingPath([{ lng: 127, lat: 37 }])).toThrow();
    expect(() => validateBuildingPath(Array.from({ length: 20_001 }, () => ({ lng: 127, lat: 37 })))).toThrow();
    expect(() =>
      validateBuildingPath([
        { lng: 127, lat: 37 },
        { lng: 200, lat: 37 },
      ]),
    ).toThrow();
    expect(() =>
      validateBuildingPath([
        { lng: 127, lat: 37 },
        { lng: 127, lat: Number.POSITIVE_INFINITY },
      ]),
    ).toThrow();
    expect(() => validateBuildingPath([{ lng: 127, lat: 37 }, null])).toThrow();
  });
});
