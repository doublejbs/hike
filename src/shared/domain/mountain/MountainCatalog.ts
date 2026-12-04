import { decodeMountain } from '../../cloud/MountainCodec';
import type { Mountain } from '../../model/Mountain';
import { isRecord } from '../../util/TypeGuard';

/** 산림청 산 목록 JSON 형식 버전 */
export const MOUNTAIN_CATALOG_VERSION = 1;

/** 개발용 스크립트가 만들어 앱에 묶는 산림청 산 목록 (F18) */
export interface MountainCatalog {
  version: typeof MOUNTAIN_CATALOG_VERSION;
  /** 만든 시각 (ISO 8601) */
  builtAt: string;
  /** 산림청 자료 기준일 (YYYY-MM-DD) */
  kfsReferenceDate: string;
  mountains: Mountain[];
}

/** 고도 내림차순, 같으면 이름순 */
const compareGeneratedMountains = (a: Mountain, b: Mountain): number =>
  b.elevation - a.elevation || a.name.localeCompare(b.name, 'ko');

/**
 * 큐레이션(주어진 순서) 뒤에 산림청 산(고도 내림차순, 같으면 이름순)을 붙인다.
 * id가 큐레이션과 같은 산림청 산은 뺀다(큐레이션이 이긴다 — 즐겨찾기 id 유지).
 */
export const mergeMountainCatalog = (curated: Mountain[], generated: Mountain[]): Mountain[] => {
  const curatedIds = new Set(curated.map((mountain) => mountain.id));
  const additions = generated
    .filter((mountain) => !curatedIds.has(mountain.id))
    .sort(compareGeneratedMountains);

  return [...curated, ...additions];
};

/**
 * 이름·영문 이름·지역 중 하나에 검색어가 들어 있는 산만 남긴다(대소문자 무시).
 * 이름 일치 → 이름 시작 → 나머지 순이며 같은 단계 안에서는 입력 순서를 유지한다. 검색어가 비면 입력 그대로.
 */
export const searchMountains = (mountains: Mountain[], query: string): Mountain[] => {
  const needle = query.trim().toLowerCase();

  if (!needle) {
    return mountains;
  }

  const exactMatches: Mountain[] = [];
  const prefixMatches: Mountain[] = [];
  const otherMatches: Mountain[] = [];

  for (const mountain of mountains) {
    const name = mountain.name.toLowerCase();

    if (name === needle) {
      exactMatches.push(mountain);
    } else if (name.startsWith(needle)) {
      prefixMatches.push(mountain);
    } else if (
      name.includes(needle) ||
      [mountain.nameEn ?? '', mountain.region].some((field) => field.toLowerCase().includes(needle))
    ) {
      otherMatches.push(mountain);
    }
  }

  return [...exactMatches, ...prefixMatches, ...otherMatches];
};

/** 묶은 산 목록 JSON 형식 검사: 버전 1, 문자열 builtAt·kfsReferenceDate, 산마다 서버 저장과 같은 산 검증 */
export const isMountainCatalog = (value: unknown): value is MountainCatalog => {
  if (!isRecord(value)) {
    return false;
  }

  return (
    value.version === MOUNTAIN_CATALOG_VERSION &&
    typeof value.builtAt === 'string' &&
    typeof value.kfsReferenceDate === 'string' &&
    Array.isArray(value.mountains) &&
    value.mountains.every((mountain: unknown) => decodeMountain(mountain) !== null)
  );
};

/** 묶은 산 목록 JSON의 산들. 형식이 깨졌으면 handleInvalid를 부르고 빈 목록 (큐레이션만 쓰게 된다) */
export const readCatalogMountains = (value: unknown, handleInvalid?: () => void): Mountain[] => {
  if (!isMountainCatalog(value)) {
    handleInvalid?.();

    return [];
  }

  return value.mountains;
};
