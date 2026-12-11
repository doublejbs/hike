/** 방문자 식별 번호(기기 저장소)와 세션 번호(탭 저장소)의 키 (F34) */
export const VISITOR_ID_STORAGE_KEY = 'trailstudio.visitorId';
export const SESSION_ID_STORAGE_KEY = 'trailstudio.sessionId';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 식별 번호 저장소 (Storage의 필요한 부분) */
export interface IdStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/**
 * 저장소에 있는 uuid를 읽고, 없거나 형식이 다르면 새로 만들어 남긴다.
 * 저장소가 없거나 읽기·쓰기에 실패하면 새로 만든 값만 돌려준다(이번 실행 동안만 쓴다) (순수 함수 — 테스트 대상)
 */
export const readOrCreateId = (storage: IdStorage | null, key: string, createId: () => string): string => {
  try {
    const stored = storage?.getItem(key) ?? null;

    if (stored !== null && UUID_PATTERN.test(stored)) {
      return stored;
    }
  } catch {
    // 읽을 수 없으면 새로 만든다
  }

  const id = createId();

  try {
    storage?.setItem(key, id);
  } catch {
    // 남길 수 없으면 이번 실행 동안만 쓴다
  }

  return id;
};
