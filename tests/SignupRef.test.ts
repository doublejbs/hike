import { describe, expect, it, vi } from 'vitest';
import type { RefAccountPort, RefStorage } from '@renderer/cloud/SignupRef';
import {
  captureSignupRef,
  readRefFromSearch,
  recordSignupRef,
  SIGNUP_REF_STORAGE_KEY,
} from '@renderer/cloud/SignupRef';

const createStorage = (initial: Record<string, string> = {}): RefStorage & { items: Record<string, string> } => {
  const items = { ...initial };

  return {
    items,
    getItem: (key) => items[key] ?? null,
    setItem: (key, value) => {
      items[key] = value;
    },
    removeItem: (key) => {
      delete items[key];
    },
  };
};

const NOW_MS = Date.parse('2026-12-11T00:00:00Z');
const HOUR_MS = 60 * 60 * 1000;

const createAccount = (
  storedRef: string | null,
  createdAtMs: number | null = NOW_MS - HOUR_MS,
): RefAccountPort & { readState: ReturnType<typeof vi.fn>; writeRef: ReturnType<typeof vi.fn> } => ({
  readState: vi.fn(async () => ({ storedRef, createdAtMs })),
  writeRef: vi.fn(async () => undefined),
});

describe('readRefFromSearch', () => {
  it.each([
    ['?ref=threads', 'threads'],
    ['?ref=Naver_Cafe', 'naver_cafe'],
    ['?a=1&ref=insta-reels', 'insta-reels'],
  ])('%s → %s', (search, expected) => {
    expect(readRefFromSearch(search)).toBe(expected);
  });

  it.each(['', '?ref=', '?ref=<script>', `?ref=${'a'.repeat(33)}`, '?ref=한글'])('형식이 다르면 null: %s', (search) => {
    expect(readRefFromSearch(search)).toBeNull();
  });
});

describe('captureSignupRef', () => {
  it('처음 들어온 출처만 남긴다', () => {
    const storage = createStorage();

    captureSignupRef('?ref=threads', storage);
    captureSignupRef('?ref=blog', storage);

    expect(storage.items[SIGNUP_REF_STORAGE_KEY]).toBe('threads');
  });

  it('저장소가 없거나 출처가 없으면 아무것도 하지 않는다', () => {
    const storage = createStorage();

    captureSignupRef('?ref=threads', null);
    captureSignupRef('', storage);

    expect(storage.items).toEqual({});
  });
});

describe('recordSignupRef', () => {
  it('계정에 출처가 없으면 남기고 보관분을 지운다', async () => {
    const storage = createStorage({ [SIGNUP_REF_STORAGE_KEY]: 'threads' });
    const account = createAccount(null);

    await recordSignupRef(storage, account, NOW_MS);

    expect(account.writeRef).toHaveBeenCalledWith('threads');
    expect(storage.items).toEqual({});
  });

  it('계정에 이미 출처가 있으면 덮지 않고 보관분만 지운다', async () => {
    const storage = createStorage({ [SIGNUP_REF_STORAGE_KEY]: 'blog' });
    const account = createAccount('threads');

    await recordSignupRef(storage, account, NOW_MS);

    expect(account.writeRef).not.toHaveBeenCalled();
    expect(storage.items).toEqual({});
  });

  it.each([
    ['하루보다 오래된 계정', NOW_MS - 25 * HOUR_MS],
    ['가입 시각을 모르는 계정', null],
  ])('%s은 가입으로 세지 않고 보관분만 지운다', async (_name, createdAtMs) => {
    const storage = createStorage({ [SIGNUP_REF_STORAGE_KEY]: 'threads' });
    const account = createAccount(null, createdAtMs);

    await recordSignupRef(storage, account, NOW_MS);

    expect(account.writeRef).not.toHaveBeenCalled();
    expect(storage.items).toEqual({});
  });

  it('보관분이 없으면 계정을 읽지 않는다', async () => {
    const account = createAccount(null);

    await recordSignupRef(createStorage(), account, NOW_MS);

    expect(account.readState).not.toHaveBeenCalled();
  });

  it('쓰기에 실패하면 보관분을 남겨 다음 로그인 때 다시 시도한다 (던지지 않는다)', async () => {
    const storage = createStorage({ [SIGNUP_REF_STORAGE_KEY]: 'threads' });
    const account = createAccount(null);

    account.writeRef.mockRejectedValueOnce(new Error('fail'));

    await expect(recordSignupRef(storage, account, NOW_MS)).resolves.toBeUndefined();
    expect(storage.items[SIGNUP_REF_STORAGE_KEY]).toBe('threads');
  });
});
