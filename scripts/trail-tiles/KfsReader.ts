import { unzipSync } from 'fflate';
import type { GeoPoint } from '../../src/shared/model/GeoPoint';
import { isRecord } from '../../src/shared/util/TypeGuard';
import { convertKfsPoint } from './KfsCoordinate';

/** 산림청 등산로 구간 (피처 하나 = 구간 하나) */
export interface KfsSegment {
  /** MNTN_CODE */
  mountainCode: string;
  /** PMNTN_SN */
  serial: number;
  /** PMNTN_NM (공백이면 없음) */
  name?: string;
  /** MNTN_NM (앞뒤 공백 제거, 비면 없음) — F18 산 목록 */
  mountainName?: string;
  /** path마다 점 목록 */
  paths: GeoPoint[][];
}

/** 산림청 산악안전지점 */
export interface KfsSpot {
  /** MNTN_CODE */
  mountainCode: string;
  /** PMNTN_SPOT */
  serial: number;
  /** MANAGE_SP2 (앞뒤 공백 제거, 비면 없음) */
  category?: string;
  /** DETAIL_SPO를 쉼표로 나눈 항목 (앞뒤 공백 제거, 빈 항목 제외) */
  details: string[];
  /** MNTN_NM (앞뒤 공백 제거, 비면 없음) — F18 산 목록 */
  mountainName?: string;
  point: GeoPoint;
}

export interface KfsData {
  segments: KfsSegment[];
  spots: KfsSpot[];
}

/** 바깥 zip 안에서 읽는 산별 묶음 (SHP·GPX 묶음은 읽지 않는다) */
const GEOJSON_ARCHIVE_SUFFIX = '_geojson.zip';
const JSON_FILE_SUFFIX = '.json';
const POLYLINE_GEOMETRY_TYPE = 'esriGeometryPolyline';
const POINT_GEOMETRY_TYPE = 'esriGeometryPoint';
const DETAIL_SEPARATOR = ',';
const PATH_SEPARATOR = '/';
const BYTE_ORDER_MARK = '﻿';

const textDecoder = new TextDecoder('utf-8');

const readTrimmedString = (value: unknown): string | undefined => {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return undefined;
  }

  const trimmed = String(value).trim();

  return trimmed === '' ? undefined : trimmed;
};

const readSerial = (value: unknown): number | null => {
  const serial = typeof value === 'string' ? Number(value.trim()) : value;

  return typeof serial === 'number' && Number.isFinite(serial) ? serial : null;
};

const readDetails = (value: unknown): string[] => {
  if (typeof value !== 'string') {
    return [];
  }

  return value
    .split(DETAIL_SEPARATOR)
    .map((item) => item.trim())
    .filter((item) => item !== '');
};

/** path 하나를 경위도로. 변환에 실패한 점이 하나라도 있거나 점이 2개 미만이면 null */
const convertPath = (value: unknown, spatialReference: unknown): GeoPoint[] | null => {
  if (!Array.isArray(value) || value.length < 2) {
    return null;
  }

  const points: GeoPoint[] = [];

  for (const coordinate of value as unknown[]) {
    if (!Array.isArray(coordinate)) {
      return null;
    }

    const [x, y] = coordinate as unknown[];

    if (typeof x !== 'number' || typeof y !== 'number') {
      return null;
    }

    const point = convertKfsPoint(x, y, spatialReference);

    if (!point) {
      return null;
    }

    points.push(point);
  }

  return points;
};

/** 바깥 zip 항목 이름(`<경로>/<산 코드>_geojson.zip`)에서 산 코드 자리를 읽는다. 비면 undefined */
const readCodeFromArchiveName = (name: string): string | undefined => {
  const baseName = name.slice(name.lastIndexOf(PATH_SEPARATOR) + 1);
  const code = baseName.slice(0, baseName.length - GEOJSON_ARCHIVE_SUFFIX.length).trim();

  return code === '' ? undefined : code;
};

const readSegment = (
  feature: unknown,
  spatialReference: unknown,
  fallbackCode?: string,
): KfsSegment | null => {
  if (!isRecord(feature) || !isRecord(feature.attributes) || !isRecord(feature.geometry)) {
    return null;
  }

  const { attributes, geometry } = feature;
  const mountainCode = readTrimmedString(attributes.MNTN_CODE) ?? fallbackCode;
  const serial = readSerial(attributes.PMNTN_SN);

  if (mountainCode === undefined || serial === null || !Array.isArray(geometry.paths)) {
    return null;
  }

  const paths = (geometry.paths as unknown[])
    .map((path) => convertPath(path, spatialReference))
    .filter((path): path is GeoPoint[] => path !== null);

  if (paths.length === 0) {
    return null;
  }

  const segment: KfsSegment = { mountainCode, serial, paths };
  const name = readTrimmedString(attributes.PMNTN_NM);

  if (name !== undefined) {
    segment.name = name;
  }

  const mountainName = readTrimmedString(attributes.MNTN_NM);

  if (mountainName !== undefined) {
    segment.mountainName = mountainName;
  }

  return segment;
};

const readSpot = (feature: unknown, spatialReference: unknown, fallbackCode?: string): KfsSpot | null => {
  if (!isRecord(feature) || !isRecord(feature.attributes) || !isRecord(feature.geometry)) {
    return null;
  }

  const { attributes, geometry } = feature;
  const mountainCode = readTrimmedString(attributes.MNTN_CODE) ?? fallbackCode;
  const serial = readSerial(attributes.PMNTN_SPOT);

  if (mountainCode === undefined || serial === null) {
    return null;
  }

  if (typeof geometry.x !== 'number' || typeof geometry.y !== 'number') {
    return null;
  }

  const point = convertKfsPoint(geometry.x, geometry.y, spatialReference);

  if (!point) {
    return null;
  }

  const spot: KfsSpot = { mountainCode, serial, details: readDetails(attributes.DETAIL_SPO), point };
  const category = readTrimmedString(attributes.MANAGE_SP2);

  if (category !== undefined) {
    spot.category = category;
  }

  const mountainName = readTrimmedString(attributes.MNTN_NM);

  if (mountainName !== undefined) {
    spot.mountainName = mountainName;
  }

  return spot;
};

const parseEsriJson = (bytes: Uint8Array): unknown => {
  const text = textDecoder.decode(bytes);

  try {
    return JSON.parse(text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text) as unknown;
  } catch {
    return null;
  }
};

/** Esri JSON 하나를 geometryType에 따라 구간 또는 지점으로 읽어 data에 더한다. MNTN_CODE가 없으면 fallbackCode를 쓴다 */
const collectEsriJson = (json: unknown, data: KfsData, fallbackCode?: string): void => {
  if (!isRecord(json) || !Array.isArray(json.features)) {
    return;
  }

  const { geometryType, spatialReference } = json;
  const features = json.features as unknown[];

  if (geometryType === POLYLINE_GEOMETRY_TYPE) {
    for (const feature of features) {
      const segment = readSegment(feature, spatialReference, fallbackCode);

      if (segment) {
        data.segments.push(segment);
      }
    }
  } else if (geometryType === POINT_GEOMETRY_TYPE) {
    for (const feature of features) {
      const spot = readSpot(feature, spatialReference, fallbackCode);

      if (spot) {
        data.spots.push(spot);
      }
    }
  }
};

/**
 * 산림청 "전체" 묶음(mountain.zip)을 읽는다. 바깥 zip의 `_geojson.zip`만 열고, 그 안의 `.json`(Esri JSON)을 geometryType으로 구분한다.
 * 안쪽 파일 이름은 CP949라 이름에 기대지 않는다. 피처에 MNTN_CODE가 없으면 바깥 항목 이름의 산 코드 자리를 쓴다
 */
export const readKfsArchive = (bytes: Uint8Array): KfsData => {
  const data: KfsData = { segments: [], spots: [] };
  const outer = unzipSync(bytes, {
    filter: (file) => file.name.toLowerCase().endsWith(GEOJSON_ARCHIVE_SUFFIX),
  });

  for (const [archiveName, innerBytes] of Object.entries(outer)) {
    const fallbackCode = readCodeFromArchiveName(archiveName);
    const inner = unzipSync(innerBytes, {
      filter: (file) => file.name.toLowerCase().endsWith(JSON_FILE_SUFFIX),
    });

    for (const jsonBytes of Object.values(inner)) {
      collectEsriJson(parseEsriJson(jsonBytes), data, fallbackCode);
    }
  }

  return data;
};
