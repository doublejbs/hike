import type { GeoPoint } from '../../model/GeoPoint';
import type { Photo } from '../../model/Photo';
import { isRecord } from '../../util/TypeGuard';

/** 썸네일을 로드할 수 있는 Wikimedia 이미지 호스트 (CSP img-src와 공용) */
export const COMMONS_IMAGE_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'];
/** 파일 설명 페이지 호스트 */
export const COMMONS_PAGE_HOST = 'commons.wikimedia.org';

/** 라이선스 전문을 열어도 되는 호스트 (외부 브라우저로 열리므로 표준 라이선스 사이트만 허용) */
const LICENSE_HOSTS = [
  'creativecommons.org',
  'www.creativecommons.org',
  'commons.wikimedia.org',
  'en.wikipedia.org',
  'www.gnu.org',
  'artlibre.org',
  'opendatacommons.org',
];

const HTTPS_PREFIX = 'https://';
const HTTP_PREFIX = /^http:\/\//i;
const HTTPS_PROTOCOL = 'https:';
/** 호스트 뒤에 경로(`/`)가 명시된 https URL만 받는다 */
const EXPLICIT_HTTPS_PATH = /^https:\/\/[^/?#]+\//i;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EARTH_GLOBE = 'earth';
const FILE_PREFIX = /^File:/i;
const FILE_EXTENSION = /\.[A-Za-z0-9]{2,5}$/;
/** 공백·역슬래시가 섞인 URL은 받지 않는다 (\s가 제어 문자 일부를, 아래 검사가 나머지를 막는다) */
const UNSAFE_URL_CHARACTERS = /[\s\\]/;
/** 이 값 미만의 코드는 제어 문자 */
const FIRST_PRINTABLE_CODE = 0x20;
const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;
/** 설명 최대 길이 (자). 일부 파일은 여러 언어 설명이 매우 길다 */
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_CODE_POINT = 0x10ffff;
const DECIMAL_RADIX = 10;
const HEX_RADIX = 16;

/** 내용까지 버리는 태그 */
const HIDDEN_ELEMENTS = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
/** 줄바꿈 역할을 하는 태그는 공백으로, 나머지 인라인 태그는 그냥 지운다 */
const BLOCK_TAGS = /<\/?(?:p|br|div|li|ul|ol|tr|td|th|table|h[1-6])\b[^>]*>/gi;
const ANY_TAG = /<[^>]*>/g;
const ENTITY = /&(#\d+|#x[0-9a-f]+|[a-z]+);/gi;
const WHITESPACE = /\s+/g;

const NAMED_ENTITIES = new Map<string, string>([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);


const decodeCodePoint = (text: string, radix: number): string | null => {
  const codePoint = Number.parseInt(text, radix);

  if (!Number.isFinite(codePoint) || codePoint <= 0 || codePoint > MAX_CODE_POINT) {
    return null;
  }

  return String.fromCodePoint(codePoint);
};

const decodeEntity = (match: string, body: string): string => {
  const lower = body.toLowerCase();

  if (lower.startsWith('#x')) {
    return decodeCodePoint(lower.slice(2), HEX_RADIX) ?? match;
  }

  if (lower.startsWith('#')) {
    return decodeCodePoint(lower.slice(1), DECIMAL_RADIX) ?? match;
  }

  return NAMED_ENTITIES.get(lower) ?? match;
};

/** HTML 조각을 평문으로 바꾼다: 태그 제거 → 엔티티 해석(한 번만) → 공백 정리 */
export const stripHtml = (text: string): string =>
  text
    .replace(HIDDEN_ELEMENTS, ' ')
    .replace(BLOCK_TAGS, ' ')
    .replace(ANY_TAG, '')
    .replace(ENTITY, decodeEntity)
    .replace(WHITESPACE, ' ')
    .trim();

const hasControlCharacter = (text: string): boolean =>
  Array.from(text).some((character) => character.charCodeAt(0) < FIRST_PRINTABLE_CODE);

const isSafeUrlText = (url: string): boolean => !UNSAFE_URL_CHARACTERS.test(url) && !hasControlCharacter(url);

const parseUrl = (url: string): URL | null => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

/**
 * 안전한 문자만 쓴 `https://<허용 호스트>/...` URL을 파싱한다. 실제 URL 파서로 프로토콜·호스트를 읽어
 * 사용자 정보(`user@host`)·포트·끝 점(`host.`)·대소문자 변형으로 허용 목록을 우회하지 못하게 한다.
 */
const parseHttpsUrlOnHost = (url: string, hosts: readonly string[]): URL | null => {
  if (!isSafeUrlText(url) || !EXPLICIT_HTTPS_PATH.test(url)) {
    return null;
  }

  const parsed = parseUrl(url);

  if (!parsed || parsed.protocol !== HTTPS_PROTOCOL || parsed.username !== '' || parsed.password !== '') {
    return null;
  }

  if (parsed.port !== '') {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase();

  return hosts.some((host) => host.toLowerCase() === hostname) ? parsed : null;
};

/** 안전한 문자만 쓴 `https://<허용 호스트>/...` URL인지 확인한다 (캐시 검증에서도 쓴다) */
export const isHttpsUrlOnHost = (url: unknown, hosts: readonly string[]): url is string =>
  typeof url === 'string' && parseHttpsUrlOnHost(url, hosts) !== null;

/** 라이선스 호스트의 https URL인지 확인한다 */
export const isAllowedLicenseUrl = (url: unknown): url is string => isHttpsUrlOnHost(url, LICENSE_HOSTS);

/** 라이선스 URL을 허용 호스트의 https URL로 정규화한다 (http는 https로 올리고, 그 외는 null) */
const normalizeLicenseUrl = (url: string): string | null => {
  const upgraded = HTTP_PREFIX.test(url) ? url.replace(HTTP_PREFIX, HTTPS_PREFIX) : url;

  return parseHttpsUrlOnHost(upgraded, LICENSE_HOSTS)?.href ?? null;
};

const readString = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const readSize = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;

/** primary 좌표를 우선 쓰고, 지구 밖(globe≠earth)이나 범위를 벗어난 좌표는 버린다 */
const readPoint = (value: unknown): GeoPoint | null => {
  if (!Array.isArray(value)) {
    return null;
  }

  const entries = value.filter(isRecord);
  const entry = entries.find((candidate) => candidate.primary === true) ?? entries[0];

  if (!entry) {
    return null;
  }

  const { lat, lon, globe } = entry;

  if (globe !== undefined && globe !== EARTH_GLOBE) {
    return null;
  }

  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }

  if (Math.abs(lat) > MAX_LATITUDE || Math.abs(lon) > MAX_LONGITUDE) {
    return null;
  }

  return { lng: lon, lat };
};

/** extmetadata.<key>.value를 평문으로 읽는다 */
const readMetadataText = (metadata: unknown, key: string): string => {
  if (!isRecord(metadata)) {
    return '';
  }

  const field = metadata[key];
  const value = isRecord(field) ? readString(field.value) : null;

  return value ? stripHtml(value) : '';
};

const toTitle = (rawTitle: string): string =>
  rawTitle.replace(FILE_PREFIX, '').replace(FILE_EXTENSION, '').trim();

const parsePage = (page: Record<string, unknown>): Photo | null => {
  const point = readPoint(page.coordinates);
  const info = Array.isArray(page.imageinfo) ? page.imageinfo.find(isRecord) : undefined;
  const pageId = page.pageid;
  const rawTitle = readString(page.title);

  if (!point || !info || typeof pageId !== 'number' || !Number.isInteger(pageId) || !rawTitle) {
    return null;
  }

  const mime = readString(info.mime);
  const thumbnailUrl = readString(info.thumburl);
  const pageUrl = readString(info.descriptionurl);

  if (!mime || !ALLOWED_MIME_TYPES.has(mime)) {
    return null;
  }

  if (!thumbnailUrl || !isHttpsUrlOnHost(thumbnailUrl, COMMONS_IMAGE_HOSTS)) {
    return null;
  }

  if (!pageUrl || !isHttpsUrlOnHost(pageUrl, [COMMONS_PAGE_HOST])) {
    return null;
  }

  const metadata = info.extmetadata;
  const photo: Photo = {
    id: `commons/${pageId}`,
    title: toTitle(rawTitle),
    point,
    thumbnailUrl,
    width: readSize(info.width),
    height: readSize(info.height),
    pageUrl,
    author: readMetadataText(metadata, 'Artist'),
    license: readMetadataText(metadata, 'LicenseShortName'),
  };
  const licenseUrl = normalizeLicenseUrl(readMetadataText(metadata, 'LicenseUrl'));
  const description = readMetadataText(metadata, 'ImageDescription').slice(0, MAX_DESCRIPTION_LENGTH);
  const takenAt = readMetadataText(metadata, 'DateTimeOriginal');

  if (licenseUrl) {
    photo.licenseUrl = licenseUrl;
  }

  if (description) {
    photo.description = description;
  }

  if (takenAt) {
    photo.takenAt = takenAt;
  }

  return photo;
};

/**
 * MediaWiki `formatversion=2` 응답(`query.pages[]`)을 Photo로 변환한다.
 * 좌표·imageinfo·썸네일이 없거나, 허용하지 않는 형식·호스트인 항목은 버리고 pageid 중복은 하나만 남긴다.
 */
export const parseCommonsResponse = (json: unknown): Photo[] => {
  if (!isRecord(json) || !isRecord(json.query) || !Array.isArray(json.query.pages)) {
    return [];
  }

  const photos: Photo[] = [];
  const seen = new Set<string>();

  for (const page of json.query.pages as unknown[]) {
    if (!isRecord(page)) {
      continue;
    }

    const photo = parsePage(page);

    if (photo && !seen.has(photo.id)) {
      seen.add(photo.id);
      photos.push(photo);
    }
  }

  return photos;
};
