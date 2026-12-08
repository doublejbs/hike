import { describe, expect, it } from 'vitest';
import type { ClockPort } from '@shared/port/ClockPort';
import type { HttpPort } from '@shared/port/HttpPort';
import { parseNominatimBoundingBox } from '@shared/domain/geo/NominatimBounds';
import { GeocodeService } from '@shared/service/GeocodeService';
import { isSupersededRequestError, SupersededRequestError } from '@shared/service/SupersededRequestError';
import { PlaceCameraMoveKind } from '@renderer/model/PlaceCameraMoveKind';
import { decidePlaceCameraMove, MIN_PLACE_BOUNDS_SPAN_DEG } from '@renderer/util/PlaceCameraMove';
import { getNextOptionIndex } from '@renderer/util/ListboxNavigation';

const POINT = { lng: 126.97, lat: 37.56 };

describe('Nominatim boundingbox 해석', () => {
  it('문자열 4개(남·북·서·동)를 숫자 범위로 바꾼다', () => {
    expect(parseNominatimBoundingBox(['37.4', '37.7', '126.7', '127.2'])).toEqual({
      south: 37.4,
      north: 37.7,
      west: 126.7,
      east: 127.2,
    });
  });

  it('숫자 배열도 받는다', () => {
    expect(parseNominatimBoundingBox([1, 2, 3, 4])).toEqual({ south: 1, north: 2, west: 3, east: 4 });
  });

  it.each([
    ['없음', undefined],
    ['배열 아님', '37.4,37.7,126.7,127.2'],
    ['개수 부족', ['37.4', '37.7', '126.7']],
    ['숫자 아님', ['37.4', 'abc', '126.7', '127.2']],
    ['빈 문자열', ['', '37.7', '126.7', '127.2']],
    ['위도 범위 밖', ['-91', '37.7', '126.7', '127.2']],
    ['경도 범위 밖', ['37.4', '37.7', '126.7', '181']],
    ['남 > 북', ['37.7', '37.4', '126.7', '127.2']],
    ['서 > 동', ['37.4', '37.7', '127.2', '126.7']],
    ['무한대', ['37.4', 'Infinity', '126.7', '127.2']],
  ])('잘못된 값이면 undefined (%s)', (_label, value) => {
    expect(parseNominatimBoundingBox(value)).toBeUndefined();
  });

  it('GeocodeService 결과에 bounds를 싣고, 잘못된 범위는 생략한다', async () => {
    const http: HttpPort = {
      fetchJson: async () => [
        { osm_type: 'relation', osm_id: 1, lat: '37.56', lon: '126.97', name: '서울', display_name: '서울, 대한민국', type: 'city', boundingbox: ['37.4', '37.7', '126.7', '127.2'] },
        { osm_type: 'node', osm_id: 2, lat: '37.5', lon: '127', name: '어딘가', display_name: '어딘가', type: 'peak', boundingbox: ['x', '1', '2', '3'] },
      ],
    };
    const clock: ClockPort = { now: () => 0, delay: async () => undefined };
    const results = await new GeocodeService({ http, clock }).searchPlace('서울');

    expect(results[0]?.bounds).toEqual({ south: 37.4, north: 37.7, west: 126.7, east: 127.2 });
    expect(results[1]).not.toHaveProperty('bounds');
    expect(results[1]?.name).toBe('어딘가');
  });
});

describe('밀린 검색 오류 판정', () => {
  it('클래스 인스턴스와 IPC를 건너며 메시지만 남은 오류 모두 알아본다', () => {
    const original = new SupersededRequestError();

    expect(isSupersededRequestError(original)).toBe(true);
    expect(isSupersededRequestError(new Error(original.message))).toBe(true);
    expect(isSupersededRequestError(new Error('지명 검색에 실패했습니다.'))).toBe(false);
    expect(isSupersededRequestError('문자열')).toBe(false);
  });
});

describe('지명 이동 방식 결정', () => {
  it('범위가 없으면 점으로 flyTo', () => {
    expect(decidePlaceCameraMove({ point: POINT })).toEqual({ kind: PlaceCameraMoveKind.FLY_TO, point: POINT });
  });

  it('범위가 있으면 fitBounds', () => {
    const bounds = { south: 37.4, north: 37.7, west: 126.7, east: 127.2 };

    expect(decidePlaceCameraMove({ point: POINT, bounds })).toEqual({ kind: PlaceCameraMoveKind.FIT_BOUNDS, bounds });
  });

  it('남북·동서 폭이 모두 기준보다 작으면 점으로 flyTo', () => {
    const tiny = MIN_PLACE_BOUNDS_SPAN_DEG / 2;
    const bounds = { south: 37.56, north: 37.56 + tiny, west: 126.97, east: 126.97 + tiny };

    expect(decidePlaceCameraMove({ point: POINT, bounds }).kind).toBe(PlaceCameraMoveKind.FLY_TO);
  });

  it('한쪽 폭이라도 기준 이상이면 fitBounds (긴 도로 등)', () => {
    const bounds = { south: 37.56, north: 37.56001, west: 126.9, east: 127.0 };

    expect(decidePlaceCameraMove({ point: POINT, bounds }).kind).toBe(PlaceCameraMoveKind.FIT_BOUNDS);
  });

  it('폭이 0인 범위(점)도 flyTo', () => {
    const bounds = { south: 37.56, north: 37.56, west: 126.97, east: 126.97 };

    expect(decidePlaceCameraMove({ point: POINT, bounds }).kind).toBe(PlaceCameraMoveKind.FLY_TO);
  });
});

describe('결과 목록 키보드 이동 인덱스', () => {
  it('목록이 비어 있으면 -1', () => {
    expect(getNextOptionIndex(-1, 0, 1)).toBe(-1);
    expect(getNextOptionIndex(2, 0, -1)).toBe(-1);
  });

  it('선택이 없을 때 아래는 처음, 위는 마지막', () => {
    expect(getNextOptionIndex(-1, 5, 1)).toBe(0);
    expect(getNextOptionIndex(-1, 5, -1)).toBe(4);
  });

  it('한 칸씩 움직이고 끝에서 반대쪽 끝으로 돈다', () => {
    expect(getNextOptionIndex(1, 5, 1)).toBe(2);
    expect(getNextOptionIndex(1, 5, -1)).toBe(0);
    expect(getNextOptionIndex(4, 5, 1)).toBe(0);
    expect(getNextOptionIndex(0, 5, -1)).toBe(4);
  });

  it('범위 밖 현재 값은 처음부터 다시 센다', () => {
    expect(getNextOptionIndex(9, 3, 1)).toBe(0);
    expect(getNextOptionIndex(9, 3, -1)).toBe(2);
  });
});
