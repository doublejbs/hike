import type { IdStorage } from './AnalyticsIdentity';

/** 내부(운영자·테스트) 기기 표시를 남기는 키와 주소 인자 (F34) */
export const INTERNAL_STORAGE_KEY = 'trailstudio.internal';
export const INTERNAL_QUERY_KEY = 'internal';

const ON = '1';
const OFF = '0';

/**
 * 이 기기가 내부 기기인지 정한다 (F34).
 * 주소에 `?internal=1`이 있으면 표시를 남기고 `?internal=0`이면 지운다. 인자가 없으면 남아 있는 표시를 따른다.
 * 저장소를 쓸 수 없으면 이번 주소의 인자만 본다 (순수 함수 — 테스트 대상)
 */
export const resolveInternalDevice = (storage: IdStorage | null, search: string): boolean => {
  const param = new URLSearchParams(search).get(INTERNAL_QUERY_KEY);

  if (param === ON || param === OFF) {
    try {
      storage?.setItem(INTERNAL_STORAGE_KEY, param);
    } catch {
      // 남길 수 없으면 이번 방문에만 적용한다
    }

    return param === ON;
  }

  try {
    return storage?.getItem(INTERNAL_STORAGE_KEY) === ON;
  } catch {
    return false;
  }
};
