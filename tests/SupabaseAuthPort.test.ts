import type { AuthChangeEvent, SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@shared/cloud/AuthProvider';
import { buildAuthStorageKey, clearAuthSessionItems } from '@renderer/cloud/AuthSessionStorage';
import { createSupabaseAuthPort, toAuthChangeKind } from '@renderer/cloud/SupabaseAuthPort';
import { AuthChangeKind } from '@renderer/model/AuthChangeKind';

type StateCallback = (event: AuthChangeEvent, session: { user: unknown } | null) => void;

const USER = { id: 'user-a', email: 'a@example.com', user_metadata: { full_name: '김등산' } };
const ACCOUNT_USER = { id: 'user-a', displayName: '김등산', email: 'a@example.com' };
const STORAGE_KEY = 'sb-example-auth-token';
const NO_SESSION_STORAGE = { storage: null, storageKey: STORAGE_KEY };

/** 키를 열거·삭제할 수 있는 메모리 localStorage */
const createKeyedStorage = (entries: Record<string, string>) => {
  const values = new Map(Object.entries(entries));

  return {
    values,
    get length(): number {
      return values.size;
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
};

const SESSION_ITEMS = {
  [STORAGE_KEY]: '{"access_token":"x"}',
  [`${STORAGE_KEY}-user`]: '{"user":{}}',
  [`${STORAGE_KEY}-code-verifier`]: 'verifier',
  [`${STORAGE_KEY}-flow-abcdefgh12-code-verifier`]: 'verifier',
  [`${STORAGE_KEY}-flows-code-verifier`]: '["abcdefgh12"]',
};
const OTHER_ITEMS = {
  'sb-other-auth-token': '{}',
  'ridgeline.device-plan-import.v1:user-a': '1',
  [`${STORAGE_KEY}x`]: 'not-ours',
};

/** onAuthStateChange·signInWithOAuth·exchangeCodeForSession만 가진 가짜 supabase auth */
const createFakeClient = () => {
  let callback: StateCallback | null = null;
  const unsubscribe = vi.fn();
  const auth = {
    onAuthStateChange: vi.fn((next: StateCallback) => {
      callback = next;

      return { data: { subscription: { unsubscribe } } };
    }),
    signInWithOAuth: vi.fn(async () => ({
      data: { url: 'https://example.supabase.co/auth/v1/authorize?provider=google', flowId: 'flow-9' },
      error: null,
    })),
    exchangeCodeForSession: vi.fn(async () => ({ data: { user: USER }, error: null })),
    signOut: vi.fn(async (): Promise<{ error: Error | null }> => ({ error: null })),
  };

  return {
    client: { auth } as unknown as SupabaseClient,
    auth,
    unsubscribe,
    emit: (event: AuthChangeEvent, session: { user: unknown } | null) => callback?.(event, session),
  };
};

describe('SupabaseAuthPort — 이벤트 매핑 (순수 함수)', () => {
  it.each([
    ['SIGNED_IN', true, AuthChangeKind.SIGNED_IN],
    ['SIGNED_OUT', false, AuthChangeKind.SIGNED_OUT],
    ['TOKEN_REFRESHED', true, AuthChangeKind.TOKEN_REFRESHED],
    ['USER_UPDATED', true, AuthChangeKind.USER_UPDATED],
    ['INITIAL_SESSION', true, null],
    ['INITIAL_SESSION', false, null],
    ['PASSWORD_RECOVERY', true, null],
    ['PASSWORD_RECOVERY', false, AuthChangeKind.SIGNED_OUT],
    ['MFA_CHALLENGE_VERIFIED', false, AuthChangeKind.SIGNED_OUT],
  ] as const)('%s (세션 %s) → %s', (event, hasSession, expected) => {
    expect(toAuthChangeKind(event as AuthChangeEvent, hasSession)).toBe(expected);
  });
});

describe('SupabaseAuthPort — 가짜 supabase auth로 구독 확인', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('INITIAL_SESSION은 알리지 않고, 나머지는 종류·사용자로 바꿔 다음 틱에 알린다', async () => {
    const fake = createFakeClient();
    const listener = vi.fn();
    const stop = createSupabaseAuthPort(fake.client, NO_SESSION_STORAGE).subscribe(listener);

    fake.emit('INITIAL_SESSION', { user: USER });
    fake.emit('SIGNED_IN', { user: USER });
    expect(listener).not.toHaveBeenCalled();

    fake.emit('TOKEN_REFRESHED', { user: USER });
    fake.emit('USER_UPDATED', { user: USER });
    fake.emit('SIGNED_OUT', null);
    // 알 수 없는 이벤트 + 세션 없음 → 로그아웃, 세션 있음 → 무시
    fake.emit('PASSWORD_RECOVERY' as AuthChangeEvent, null);
    fake.emit('PASSWORD_RECOVERY' as AuthChangeEvent, { user: USER });
    await vi.runAllTimersAsync();

    expect(listener.mock.calls).toEqual([
      [AuthChangeKind.SIGNED_IN, ACCOUNT_USER],
      [AuthChangeKind.TOKEN_REFRESHED, ACCOUNT_USER],
      [AuthChangeKind.USER_UPDATED, ACCOUNT_USER],
      [AuthChangeKind.SIGNED_OUT, null],
      [AuthChangeKind.SIGNED_OUT, null],
    ]);

    stop();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('인가 URL 생성 결과의 flowId를 돌려주고, 교환할 때 그 flowId를 넘긴다', async () => {
    const fake = createFakeClient();
    const port = createSupabaseAuthPort(fake.client, NO_SESSION_STORAGE);

    expect(await port.startOAuth(AuthProvider.GOOGLE, 'http://127.0.0.1:47821/auth/callback')).toEqual({
      url: 'https://example.supabase.co/auth/v1/authorize?provider=google',
      flowId: 'flow-9',
    });
    expect(fake.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: AuthProvider.GOOGLE,
      options: { redirectTo: 'http://127.0.0.1:47821/auth/callback', skipBrowserRedirect: true },
    });

    expect(await port.exchangeCode('code-1', 'flow-9')).toEqual(ACCOUNT_USER);
    expect(fake.auth.exchangeCodeForSession).toHaveBeenLastCalledWith('code-1', { flowId: 'flow-9' });

    await port.exchangeCode('code-2', null);
    expect(fake.auth.exchangeCodeForSession).toHaveBeenLastCalledWith('code-2', undefined);
  });

  it('flowId가 없는 인가 결과는 null로 돌려준다', async () => {
    const fake = createFakeClient();

    fake.auth.signInWithOAuth.mockResolvedValueOnce({
      data: { url: 'https://example.supabase.co/auth/v1/authorize', flowId: undefined as unknown as string },
      error: null,
    });

    const start = await createSupabaseAuthPort(fake.client, NO_SESSION_STORAGE).startOAuth(
      AuthProvider.KAKAO,
      'https://app.test/',
    );

    expect(start.flowId).toBeNull();
  });
});

describe('SupabaseAuthPort — 로그아웃 실패 시 로컬 세션 항목 정리', () => {
  it('저장 키는 supabase-js 기본 규칙(sb-<호스트 첫 마디>-auth-token)과 같다', () => {
    expect(buildAuthStorageKey('https://abcdefgh.supabase.co')).toBe('sb-abcdefgh-auth-token');
    expect(buildAuthStorageKey('http://127.0.0.1:54321')).toBe('sb-127-auth-token');
  });

  it('저장 키와 그 키로 시작하는 항목만 지우고 다른 항목은 남긴다', () => {
    const storage = createKeyedStorage({ ...SESSION_ITEMS, ...OTHER_ITEMS });

    clearAuthSessionItems(storage, STORAGE_KEY);

    expect([...storage.values.keys()].sort()).toEqual(Object.keys(OTHER_ITEMS).sort());
  });

  it('저장소를 쓸 수 없어도 던지지 않는다', () => {
    const storage = {
      length: 1,
      key: () => {
        throw new Error('접근 거부');
      },
      removeItem: () => undefined,
    };

    expect(() => clearAuthSessionItems(storage, STORAGE_KEY)).not.toThrow();
    expect(() => clearAuthSessionItems(null, STORAGE_KEY)).not.toThrow();
  });

  it.each([
    ['오류 결과', async () => ({ error: new Error('세션 확인 실패') })],
    [
      'throw',
      async (): Promise<{ error: Error | null }> => {
        throw new Error('잠금 시간 초과');
      },
    ],
  ])(
    'signOut이 실패(%s)했는데 세션 항목이 남아 있으면 이 기기의 세션 항목을 직접 지우고 직접 지웠다고(true) 알린다',
    async (_name, signOut) => {
      const fake = createFakeClient();
      const storage = createKeyedStorage({ ...SESSION_ITEMS, ...OTHER_ITEMS });

      fake.auth.signOut.mockImplementation(signOut);
      await expect(
        createSupabaseAuthPort(fake.client, { storage, storageKey: STORAGE_KEY }).signOut(),
      ).resolves.toBe(true);

      expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
      expect([...storage.values.keys()].sort()).toEqual(Object.keys(OTHER_ITEMS).sort());
    },
  );

  it('오류 결과인데 세션 항목이 이미 지워졌으면(supabase-js가 먼저 지우고 SIGNED_OUT을 알렸다) 저장소를 건드리지 않고 false를 돌려준다', async () => {
    const fake = createFakeClient();
    // 서버 요청을 기다리는 사이 다시 로그인을 시작해 남은 진행 중 verifier (늦은 삭제가 지우면 안 된다)
    const pendingItems = {
      [`${STORAGE_KEY}-flow-newflow123-code-verifier`]: 'verifier',
      [`${STORAGE_KEY}-flows-code-verifier`]: '["newflow123"]',
    };
    const storage = createKeyedStorage({ ...pendingItems, ...OTHER_ITEMS });

    fake.auth.signOut.mockImplementation(async () => ({ error: new Error('네트워크 오류') }));
    await expect(
      createSupabaseAuthPort(fake.client, { storage, storageKey: STORAGE_KEY }).signOut(),
    ).resolves.toBe(false);

    expect([...storage.values.keys()].sort()).toEqual(
      Object.keys({ ...pendingItems, ...OTHER_ITEMS }).sort(),
    );
  });

  it('throw 했는데 세션 항목이 없으면 저장소를 건드리지 않되 SIGNED_OUT을 장담할 수 없어 true를 돌려준다', async () => {
    const fake = createFakeClient();
    const pendingItems = { [`${STORAGE_KEY}-flow-newflow123-code-verifier`]: 'verifier' };
    const storage = createKeyedStorage({ ...pendingItems, ...OTHER_ITEMS });

    fake.auth.signOut.mockImplementation(async () => {
      throw new Error('잠금 시간 초과');
    });
    await expect(
      createSupabaseAuthPort(fake.client, { storage, storageKey: STORAGE_KEY }).signOut(),
    ).resolves.toBe(true);

    expect(storage.values.size).toBe(Object.keys({ ...pendingItems, ...OTHER_ITEMS }).length);
  });

  it('signOut이 성공하면 저장소를 직접 건드리지 않고(supabase-js가 지우고 SIGNED_OUT을 알린다) false를 돌려준다', async () => {
    const fake = createFakeClient();
    const storage = createKeyedStorage({ ...SESSION_ITEMS });

    await expect(
      createSupabaseAuthPort(fake.client, { storage, storageKey: STORAGE_KEY }).signOut(),
    ).resolves.toBe(false);

    expect(storage.values.size).toBe(Object.keys(SESSION_ITEMS).length);
  });
});

describe('AuthSessionStorage — 저장 키가 실제 supabase-js 기본값과 같은지', () => {
  it('실제 createClient가 정한 auth storageKey와 buildAuthStorageKey 결과가 같다 (네트워크 요청 없음)', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const origin = 'https://abcd1234.supabase.co';
    const fetchSpy = vi.fn(async () => {
      throw new Error('테스트에서는 네트워크 요청을 보내지 않는다');
    });
    const client = createClient(origin, 'fake-anon-key-for-storage-key-test-0123456789', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: fetchSpy },
    });
    // storageKey는 auth-js GoTrueClient의 protected 속성이다
    const { storageKey } = client.auth as unknown as { storageKey: string };

    // 초기화(initialize)가 끝날 때까지 기다린 뒤에도 요청이 없어야 한다
    await client.auth.getSession();

    expect(storageKey).toBe(buildAuthStorageKey(origin));
    expect(storageKey).toBe('sb-abcd1234-auth-token');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
