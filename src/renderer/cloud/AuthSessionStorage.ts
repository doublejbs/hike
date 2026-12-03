/** supabase-js가 세션을 보관하는 저장소(localStorage)의 필요한 부분 — 키를 열거하고 지운다 */
export interface AuthItemStorage {
  readonly length: number;
  key: (index: number) => string | null;
  removeItem: (key: string) => void;
}

/** 로그아웃이 실패했을 때 직접 지울 세션 저장 위치 */
export interface AuthSessionLocation {
  /** 쓸 수 없으면 null */
  storage: AuthItemStorage | null;
  /** supabase-js 저장 키 (CloudClient가 같은 값을 auth.storageKey로 넘긴다) */
  storageKey: string;
}

/**
 * supabase-js 기본 저장 키와 같은 규칙(`sb-<호스트 첫 마디>-auth-token`).
 * CloudClient가 이 값을 명시적으로 넘기므로 기존 기기의 세션이 그대로 이어지고, 직접 지울 키도 확실히 안다.
 */
export const buildAuthStorageKey = (origin: string): string =>
  `sb-${new URL(origin).hostname.split('.')[0] ?? ''}-auth-token`;

/** 세션 항목(저장 키 자체)이 저장소에 남아 있는지. 확인할 수 없으면 false. 던지지 않는다 */
export const hasAuthSessionItem = (storage: AuthItemStorage | null, storageKey: string): boolean => {
  if (storage === null) {
    return false;
  }

  try {
    for (let index = 0; index < storage.length; index += 1) {
      if (storage.key(index) === storageKey) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
};

/**
 * 이 기기의 세션 저장 항목을 지운다: 저장 키 자체와 그 키로 시작하는 항목(`-user`, PKCE verifier 등).
 * supabase-js의 signOut이 실패했을 때만 쓴다. 던지지 않는다.
 * 웹에서는 다른 탭의 진행 중 verifier도 지워지며, 이는 supabase-js `_removeSession`(로그아웃)과 같은 동작이다.
 */
export const clearAuthSessionItems = (storage: AuthItemStorage | null, storageKey: string): void => {
  if (storage === null) {
    return;
  }

  try {
    const prefix = `${storageKey}-`;
    const keys: string[] = [];

    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);

      if (key !== null && (key === storageKey || key.startsWith(prefix))) {
        keys.push(key);
      }
    }

    for (const key of keys) {
      storage.removeItem(key);
    }
  } catch {
    // 저장소를 쓸 수 없으면 지울 수 있는 것이 없다 (화면은 이미 로그아웃 상태다)
  }
};
