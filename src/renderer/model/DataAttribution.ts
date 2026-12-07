import { DEM_ATTRIBUTION, SATELLITE_ATTRIBUTION } from '@renderer/map/MapStyle';
import { DataAttributionKey } from './DataAttributionKey';

/** 데이터 출처 한 항목: 표시 문구와 출처 페이지 링크 */
export interface DataAttribution {
  key: DataAttributionKey;
  label: string;
  url: string;
}

const SUMMARY_SEPARATOR = ' · ';

/** 표시 순서 — 필수 표기 조건이 엄격한 것부터 (좁으면 뒤쪽부터 잘린다). 비어 있지 않은 튜플로 선언해 첫 항목 접근이 undefined가 되지 않게 한다 */
export const DATA_ATTRIBUTIONS: readonly [DataAttribution, ...DataAttribution[]] = [
  {
    key: DataAttributionKey.OPEN_STREET_MAP,
    label: '© OpenStreetMap contributors (ODbL)',
    url: 'https://www.openstreetmap.org/copyright',
  },
  {
    key: DataAttributionKey.KOREA_FOREST_SERVICE,
    label: '산림청 등산로 정보',
    url: 'https://www.data.go.kr/data/3034022/fileData.do',
  },
  {
    key: DataAttributionKey.OPEN_METEO,
    label: 'Weather data by Open-Meteo.com',
    url: 'https://open-meteo.com/',
  },
  {
    key: DataAttributionKey.OPEN_MAP_TILES,
    label: '© OpenMapTiles',
    url: 'https://www.openmaptiles.org/',
  },
  {
    key: DataAttributionKey.OPEN_FREE_MAP,
    label: 'OpenFreeMap',
    url: 'https://openfreemap.org/',
  },
  {
    key: DataAttributionKey.SATELLITE,
    label: `© ${SATELLITE_ATTRIBUTION}`,
    url: 'https://www.esri.com/en-us/legal/terms/data-attributions',
  },
  {
    key: DataAttributionKey.TERRAIN,
    label: DEM_ATTRIBUTION,
    url: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
  },
  {
    key: DataAttributionKey.WIKIMEDIA_COMMONS,
    label: 'Wikimedia Commons',
    url: 'https://commons.wikimedia.org/',
  },
  {
    key: DataAttributionKey.KFS_FOREST_TRIP,
    label: '산림청 숲나들e — 동서트레일',
    url: 'https://www.foresttrip.go.kr/',
  },
];

/** 전체 출처 문구 한 줄 (묶음의 title용) */
export const formatDataAttributionSummary = (): string =>
  DATA_ATTRIBUTIONS.map((attribution) => attribution.label).join(SUMMARY_SEPARATOR);

/** 출처 버튼의 접근성 이름 */
export const formatDataAttributionActionLabel = (attribution: DataAttribution): string =>
  `${attribution.label} — 출처 페이지 열기`;
