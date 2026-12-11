import type { SupabaseClient } from '@supabase/supabase-js';

/** 유입 출처(?ref=)를 로그인 전까지 보관하는 localStorage 키 */
export const SIGNUP_REF_STORAGE_KEY = 'trailstudio.signupRef';
/** 계정 메타데이터(raw_user_meta_data)에 남기는 키 */
export const SIGNUP_REF_METADATA_KEY = 'signup_ref';

const REF_QUERY_KEY = 'ref';

/** 가입한 지 이 시간 안의 계정에만 남긴다 (기존 계정이 출처 링크로 다시 들어와도 가입으로 세지 않게) */
export const SIGNUP_REF_MAX_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000;
/** 영문 소문자·숫자·_·- 1~32자만 받는다 (그 밖은 버린다) */
const REF_PATTERN = /^[a-z0-9_-]{1,32}$/;

/** 유입 출처 저장소 (localStorage의 필요한 부분) */
export interface RefStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

/** 주소 쿼리(location.search)의 ref 값 (소문자로 맞춘다). 없거나 형식이 다르면 null */
export const readRefFromSearch = (search: string): string | null => {
  const ref = new URLSearchParams(search).get(REF_QUERY_KEY)?.trim().toLowerCase() ?? '';

  return REF_PATTERN.test(ref) ? ref : null;
};

/** 처음 들어온 출처만 남긴다 (이미 있으면 덮지 않는다). 저장소를 쓸 수 없으면 아무것도 하지 않는다 */
export const captureSignupRef = (search: string, storage: RefStorage | null): void => {
  const ref = readRefFromSearch(search);

  if (ref === null || storage === null) {
    return;
  }

  try {
    if (storage.getItem(SIGNUP_REF_STORAGE_KEY) === null) {
      storage.setItem(SIGNUP_REF_STORAGE_KEY, ref);
    }
  } catch {
    // 저장소를 쓸 수 없으면 출처를 남기지 않는다
  }
};

/** 계정의 출처 기록 상태 */
export interface RefAccountState {
  /** 이미 남은 출처. 없으면 null */
  storedRef: string | null;
  /** 계정을 만든 시각 (ms). 알 수 없으면 null */
  createdAtMs: number | null;
}

/** 계정 메타데이터 읽기·쓰기 (supabase-js auth의 필요한 부분) */
export interface RefAccountPort {
  readState: () => Promise<RefAccountState>;
  writeRef: (ref: string) => Promise<void>;
}

export const createSupabaseRefAccountPort = (client: SupabaseClient): RefAccountPort => ({
  readState: async () => {
    const { data, error } = await client.auth.getUser();

    if (error || !data.user) {
      throw new Error('USER_UNAVAILABLE');
    }

    const value: unknown = data.user.user_metadata?.[SIGNUP_REF_METADATA_KEY];
    const createdAtMs = Date.parse(data.user.created_at);

    return {
      storedRef: typeof value === 'string' ? value : null,
      createdAtMs: Number.isNaN(createdAtMs) ? null : createdAtMs,
    };
  },
  writeRef: async (ref) => {
    const { error } = await client.auth.updateUser({ data: { [SIGNUP_REF_METADATA_KEY]: ref } });

    if (error) {
      throw new Error('UPDATE_FAILED');
    }
  },
});

/**
 * 로그인한 계정이 막 가입한 계정(SIGNUP_REF_MAX_ACCOUNT_AGE_MS 안)이면 보관해 둔 유입 출처를 한 번 남긴다.
 * 이미 출처가 있으면 덮지 않는다(처음 출처 유지). 기존 계정이면 남기지 않는다.
 * 판단을 마치면 보관분을 지우고, 읽기·쓰기에 실패하면 보관분을 두고 다음 로그인 때 다시 시도한다. 던지지 않는다.
 */
export const recordSignupRef = async (
  storage: RefStorage | null,
  account: RefAccountPort,
  nowMs: number = Date.now(),
): Promise<void> => {
  if (storage === null) {
    return;
  }

  let ref: string | null;

  try {
    ref = storage.getItem(SIGNUP_REF_STORAGE_KEY);
  } catch {
    return;
  }

  if (ref === null) {
    return;
  }

  try {
    const { storedRef, createdAtMs } = await account.readState();
    const isNewAccount = createdAtMs !== null && nowMs - createdAtMs <= SIGNUP_REF_MAX_ACCOUNT_AGE_MS;

    if (storedRef === null && isNewAccount) {
      await account.writeRef(ref);
    }

    storage.removeItem(SIGNUP_REF_STORAGE_KEY);
  } catch {
    // 다음 로그인 때 다시 시도한다
  }
};
