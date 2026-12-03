import { describe, expect, it } from 'vitest';
import { parseGpx, serializeGpx } from '@shared/domain/gpx/GpxCodec';
import type { RoutePlan } from '@shared/model/RoutePlan';

const PLAN: RoutePlan = {
  id: 'plan-1',
  name: '북한산 <백운대> & 종주',
  mountain: { id: 'bukhansan', name: '북한산', elevation: 836, region: '서울', summit: { lng: 126.9779, lat: 37.6584 } },
  waypoints: [
    { lng: 126.99, lat: 37.64 },
    { lng: 126.9779, lat: 37.6584 },
  ],
  path: [
    { lng: 126.99, lat: 37.64, elevation: 210.4 },
    { lng: 126.985, lat: 37.65, elevation: 520 },
    { lng: 126.9779, lat: 37.6584, elevation: 835.6 },
  ],
  departure: '2026-12-05T22:00:00.000Z',
  memo: '',
  createdAt: '2026-12-02T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
};

describe('GpxCodec', () => {
  it('GPX 1.1 문서로 직렬화하고 특수문자를 이스케이프한다', () => {
    const xml = serializeGpx(PLAN);

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<gpx version="1.1"');
    expect(xml).toContain('xmlns="http://www.topografix.com/GPX/1/1"');
    expect(xml).toContain('북한산 &lt;백운대&gt; &amp; 종주');
    expect(xml).toContain('<trkpt lat="37.64" lon="126.99">');
    expect(xml).toContain('<ele>210.4</ele>');
    expect(xml.match(/<trkpt /g)).toHaveLength(3);
    expect(xml.match(/<wpt /g)).toHaveLength(2);
  });

  it('직렬화한 문서를 다시 읽으면 같은 경로가 나온다', () => {
    const parsed = parseGpx(serializeGpx(PLAN));

    expect(parsed.name).toBe(PLAN.name);
    expect(parsed.path).toEqual(PLAN.path);
    expect(parsed.waypoints).toEqual(PLAN.waypoints);
  });

  it('외부 GPX(속성 순서 다름, ele 없음, rtept)를 읽는다', () => {
    const xml = `<?xml version="1.0"?>
      <gpx version="1.1" creator="other">
        <trk><name>Track A</name><trkseg>
          <trkpt lon="127.1" lat="37.1"><ele>100</ele><time>2026-01-01T00:00:00Z</time></trkpt>
          <trkpt lon="127.2" lat="37.2"/>
        </trkseg></trk>
      </gpx>`;
    const parsed = parseGpx(xml);

    expect(parsed.name).toBe('Track A');
    expect(parsed.path).toEqual([
      { lng: 127.1, lat: 37.1, elevation: 100 },
      { lng: 127.2, lat: 37.2, elevation: 0 },
    ]);
    expect(parsed.waypoints).toEqual([]);

    const route = parseGpx('<gpx><rte><rtept lat="1" lon="2"></rtept><rtept lat="3" lon="4"></rtept></rte></gpx>');

    expect(route.path).toHaveLength(2);
    expect(route.name).toBe('');
  });

  it('트랙 포인트가 없으면 에러를 던진다', () => {
    expect(() => parseGpx('<gpx></gpx>')).toThrow();
    expect(() => parseGpx('not xml')).toThrow();
  });
});
