import { describe, expect, it } from 'vitest';
import { BASE_MAP_ATTRIBUTION } from '@renderer/map/BaseMapLayers';
import { DEM_ATTRIBUTION, SATELLITE_ATTRIBUTION } from '@renderer/map/MapStyle';
import {
  DATA_ATTRIBUTIONS,
  formatDataAttributionActionLabel,
  formatDataAttributionSummary,
} from '@renderer/model/DataAttribution';
import { DataAttributionKey } from '@renderer/model/DataAttributionKey';
import { validateHttpsUrl } from '@shared/validation/InputValidator';

const findAttribution = (key: DataAttributionKey) => {
  const found = DATA_ATTRIBUTIONS.find((attribution) => attribution.key === key);

  if (!found) {
    throw new Error(`출처 항목 없음: ${key}`);
  }

  return found;
};

describe('데이터 출처 표기 (F16)', () => {
  it('항목 순서: 필수 조건이 엄격한 것부터', () => {
    expect(DATA_ATTRIBUTIONS.map((attribution) => attribution.key)).toEqual([
      DataAttributionKey.OPEN_STREET_MAP,
      DataAttributionKey.KOREA_FOREST_SERVICE,
      DataAttributionKey.OPEN_METEO,
      DataAttributionKey.OPEN_MAP_TILES,
      DataAttributionKey.OPEN_FREE_MAP,
      DataAttributionKey.SATELLITE,
      DataAttributionKey.TERRAIN,
      DataAttributionKey.WIKIMEDIA_COMMONS,
      DataAttributionKey.KFS_FOREST_TRIP,
    ]);
  });

  it('키는 겹치지 않고 enum 전체를 덮는다', () => {
    const keys = DATA_ATTRIBUTIONS.map((attribution) => attribution.key);

    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(keys)).toEqual(new Set(Object.values(DataAttributionKey)));
  });

  it('모든 링크는 검증기를 통과하는 https 주소다', () => {
    for (const attribution of DATA_ATTRIBUTIONS) {
      expect(validateHttpsUrl(attribution.url)).toBe(attribution.url);
      expect(new URL(attribution.url).protocol).toBe('https:');
    }
  });

  it('OpenStreetMap: 저작권 페이지로 잇고 ODbL을 밝힌다', () => {
    const osm = findAttribution(DataAttributionKey.OPEN_STREET_MAP);

    expect(osm.label).toBe('© OpenStreetMap contributors (ODbL)');
    expect(osm.url).toBe('https://www.openstreetmap.org/copyright');
  });

  it('산림청: 공공데이터포털 등산로 데이터 페이지로 잇는다 (F17)', () => {
    expect(findAttribution(DataAttributionKey.KOREA_FOREST_SERVICE)).toMatchObject({
      label: '산림청 등산로 정보',
      url: 'https://www.data.go.kr/data/3034022/fileData.do',
    });
  });

  it('산림청 숲나들e: 동서트레일 출처를 맨 뒤에 둔다 (F19)', () => {
    expect(findAttribution(DataAttributionKey.KFS_FOREST_TRIP)).toMatchObject({
      label: '산림청 숲나들e — 동서트레일',
      url: 'https://www.foresttrip.go.kr/',
    });
    expect(DATA_ATTRIBUTIONS.at(-1)?.key).toBe(DataAttributionKey.KFS_FOREST_TRIP);
  });

  it('Open-Meteo: 요구 문구와 링크', () => {
    const weather = findAttribution(DataAttributionKey.OPEN_METEO);

    expect(weather.label).toBe('Weather data by Open-Meteo.com');
    expect(weather.url).toBe('https://open-meteo.com/');
  });

  it('나머지 항목의 문구와 링크', () => {
    expect(findAttribution(DataAttributionKey.OPEN_MAP_TILES)).toMatchObject({
      label: '© OpenMapTiles',
      url: 'https://www.openmaptiles.org/',
    });
    expect(findAttribution(DataAttributionKey.OPEN_FREE_MAP)).toMatchObject({
      label: 'OpenFreeMap',
      url: 'https://openfreemap.org/',
    });
    expect(findAttribution(DataAttributionKey.SATELLITE).url).toBe(
      'https://www.esri.com/en-us/legal/terms/data-attributions',
    );
    expect(findAttribution(DataAttributionKey.TERRAIN).url).toBe(
      'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
    );
    expect(findAttribution(DataAttributionKey.WIKIMEDIA_COMMONS)).toMatchObject({
      label: 'Wikimedia Commons',
      url: 'https://commons.wikimedia.org/',
    });
  });

  it('지도 소스의 attribution 값과 어긋나지 않는다', () => {
    expect(findAttribution(DataAttributionKey.SATELLITE).label).toBe(`© ${SATELLITE_ATTRIBUTION}`);
    expect(findAttribution(DataAttributionKey.TERRAIN).label).toBe(DEM_ATTRIBUTION);
    expect(BASE_MAP_ATTRIBUTION).toContain(findAttribution(DataAttributionKey.OPEN_MAP_TILES).label);
    expect(BASE_MAP_ATTRIBUTION).toContain(findAttribution(DataAttributionKey.OPEN_FREE_MAP).label);
  });

  it('전체 문구 한 줄: 표시 순서대로 " · "로 잇는다', () => {
    expect(formatDataAttributionSummary()).toBe(
      DATA_ATTRIBUTIONS.map((attribution) => attribution.label).join(' · '),
    );
    expect(formatDataAttributionSummary().startsWith('© OpenStreetMap contributors (ODbL) · ')).toBe(true);
  });

  it('접근성 이름: 문구 + 동작', () => {
    expect(formatDataAttributionActionLabel(findAttribution(DataAttributionKey.OPEN_METEO))).toBe(
      'Weather data by Open-Meteo.com — 출처 페이지 열기',
    );
  });
});
