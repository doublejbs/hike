import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OAUTH_MOBILE_REDIRECT_URL } from '@shared/cloud/OAuthCallback';
import {
  BROWSER_FINISHED_GRACE_MS,
  MOBILE_OAUTH_TIMEOUT_MS,
  createDeepLinkOAuthAdapter,
} from '@mobile/DeepLinkOAuthAdapter';
import type { ListenerHandle } from '@mobile/DeepLinkOAuthAdapter';

const ORIGIN = 'https://proj.supabase.co';
const AUTHORIZE_URL = `${ORIGIN}/auth/v1/authorize?provider=google&redirect_to=trailstudio%3A%2F%2Fauth%2Fcallback`;
const CALLBACK_URL = `${OAUTH_MOBILE_REDIRECT_URL}?code=secret-code`;
const OPEN_FAILED_MESSAGE = '로그인 창을 열지 못했습니다. 다시 시도해 주세요.';

/** Capacitor App·Browser 플러그인 대역: 등록된 리스너를 기록하고 이벤트를 흘려보낸다 */
const createFakeNative = () => {
  const urlHandlers = new Set<(url: string) => void>();
  const finishedHandlers = new Set<() => void>();
  const createHandle = <T>(handlers: Set<T>, handler: T): ListenerHandle => ({
    remove: vi.fn(async () => {
      handlers.delete(handler);
    }),
  });
  const deps = {
    supabaseOrigin: ORIGIN as string | null,
    openBrowser: vi.fn(async (_url: string) => undefined),
    closeBrowser: vi.fn(async () => undefined),
    addUrlOpenListener: vi.fn(async (handler: (url: string) => void) => {
      urlHandlers.add(handler);

      return createHandle(urlHandlers, handler);
    }),
    addBrowserFinishedListener: vi.fn(async (handler: () => void) => {
      finishedHandlers.add(handler);

      return createHandle(finishedHandlers, handler);
    }),
  };

  return {
    deps,
    emitUrl: (url: string) => {
      for (const handler of [...urlHandlers]) {
        handler(url);
      }
    },
    emitFinished: () => {
      for (const handler of [...finishedHandlers]) {
        handler();
      }
    },
    countListeners: () => urlHandlers.size + finishedHandlers.size,
  };
};

/** 리스너 등록·브라우저 열기(비동기)가 끝나도록 마이크로태스크를 비운다 */
const flushPromises = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
};

describe('DeepLinkOAuthAdapter (모바일 딥링크 로그인)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('redirect URL은 trailstudio://auth/callback, 시간 상한은 5분', async () => {
    const { deps } = createFakeNative();
    const adapter = createDeepLinkOAuthAdapter(deps);

    expect(await adapter.getOAuthRedirectUrl()).toBe('trailstudio://auth/callback');
    expect(MOBILE_OAUTH_TIMEOUT_MS).toBe(300_000);
  });

  it('리스너를 등록한 뒤 인가 URL로 브라우저를 열고, 콜백을 받으면 시트를 닫고 그 URL로 resolve한다', async () => {
    const native = createFakeNative();
    const adapter = createDeepLinkOAuthAdapter(native.deps);
    const pending = adapter.beginOAuth(AUTHORIZE_URL);

    await flushPromises();

    expect(native.deps.openBrowser).toHaveBeenCalledWith(AUTHORIZE_URL);
    expect(native.deps.addUrlOpenListener.mock.invocationCallOrder[0]).toBeLessThan(
      native.deps.openBrowser.mock.invocationCallOrder[0] ?? 0,
    );
    expect(native.deps.addBrowserFinishedListener.mock.invocationCallOrder[0]).toBeLessThan(
      native.deps.openBrowser.mock.invocationCallOrder[0] ?? 0,
    );

    native.emitUrl(CALLBACK_URL);

    await expect(pending).resolves.toBe(CALLBACK_URL);
    expect(native.deps.closeBrowser).toHaveBeenCalledTimes(1);
    expect(native.countListeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('시트 닫기가 실패해도 콜백 URL로 resolve한다', async () => {
    const native = createFakeNative();

    native.deps.closeBrowser.mockRejectedValueOnce(new Error('not open'));

    const adapter = createDeepLinkOAuthAdapter(native.deps);
    const pending = adapter.beginOAuth(AUTHORIZE_URL);

    await flushPromises();
    native.emitUrl(CALLBACK_URL);

    await expect(pending).resolves.toBe(CALLBACK_URL);
  });

  it('다른 URL·접두사만 비슷한 URL·8192자 초과 URL은 무시하고 계속 기다린다', async () => {
    const native = createFakeNative();
    const adapter = createDeepLinkOAuthAdapter(native.deps);
    const settled = vi.fn();
    const pending = adapter.beginOAuth(AUTHORIZE_URL).then((value) => {
      settled(value);

      return value;
    });

    await flushPromises();

    const tooLong = `${OAUTH_MOBILE_REDIRECT_URL}?code=${'a'.repeat(8192)}`;

    for (const url of [
      'https://example.com/auth/callback?code=x',
      'trailstudio://other',
      'trailstudio://auth/callbackx?code=x',
      'trailstudio://evil/auth/callback?code=x',
      'ridgeline://auth/callback?code=x',
      tooLong,
    ]) {
      native.emitUrl(url);
    }

    await flushPromises();

    expect(settled).not.toHaveBeenCalled();
    expect(native.deps.closeBrowser).not.toHaveBeenCalled();

    native.emitUrl(CALLBACK_URL);

    await expect(pending).resolves.toBe(CALLBACK_URL);
  });

  it('사용자가 시트를 닫으면(browserFinished) 유예 시간 뒤 null로 끝내고 리스너를 해제한다', async () => {
    const native = createFakeNative();
    const adapter = createDeepLinkOAuthAdapter(native.deps);
    const settled = vi.fn();
    const pending = adapter.beginOAuth(AUTHORIZE_URL);

    void pending.then(settled);
    await flushPromises();
    native.emitFinished();
    await vi.advanceTimersByTimeAsync(BROWSER_FINISHED_GRACE_MS - 1);

    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    await expect(pending).resolves.toBeNull();
    expect(native.countListeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('시트가 닫힌 직후 콜백이 오면(Android) 콜백 URL로 resolve한다', async () => {
    const native = createFakeNative();
    const adapter = createDeepLinkOAuthAdapter(native.deps);
    const pending = adapter.beginOAuth(AUTHORIZE_URL);

    await flushPromises();
    native.emitFinished();
    await vi.advanceTimersByTimeAsync(BROWSER_FINISHED_GRACE_MS / 2);
    native.emitUrl(CALLBACK_URL);

    await expect(pending).resolves.toBe(CALLBACK_URL);
    expect(native.countListeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('5분 안에 콜백이 없으면 시트를 닫고 null', async () => {
    const native = createFakeNative();
    const adapter = createDeepLinkOAuthAdapter(native.deps);
    const settled = vi.fn();
    const pending = adapter.beginOAuth(AUTHORIZE_URL).then((value) => {
      settled(value);

      return value;
    });

    await flushPromises();
    await vi.advanceTimersByTimeAsync(MOBILE_OAUTH_TIMEOUT_MS - 1);

    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    await expect(pending).resolves.toBeNull();
    expect(native.deps.closeBrowser).toHaveBeenCalledTimes(1);
    expect(native.countListeners()).toBe(0);
  });

  it('timeoutMs를 주입하면 그 시간으로 끝낸다', async () => {
    const native = createFakeNative();
    const adapter = createDeepLinkOAuthAdapter({ ...native.deps, timeoutMs: 1000 });
    const pending = adapter.beginOAuth(AUTHORIZE_URL);

    await flushPromises();
    await vi.advanceTimersByTimeAsync(1000);

    await expect(pending).resolves.toBeNull();
  });

  it('새 시도는 이전 시도를 null로 끝내고, 이전 리스너는 해제된다', async () => {
    const native = createFakeNative();
    const adapter = createDeepLinkOAuthAdapter(native.deps);
    const first = adapter.beginOAuth(AUTHORIZE_URL);

    await flushPromises();

    const second = adapter.beginOAuth(AUTHORIZE_URL);

    await expect(first).resolves.toBeNull();
    await flushPromises();

    // 새 시도의 리스너 2개만 남는다
    expect(native.countListeners()).toBe(2);

    native.emitUrl(CALLBACK_URL);

    await expect(second).resolves.toBe(CALLBACK_URL);
    expect(native.countListeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('한 대기는 두 번 resolve되지 않는다 (콜백 뒤 시트 닫힘·시간 초과는 무시)', async () => {
    const native = createFakeNative();
    const adapter = createDeepLinkOAuthAdapter(native.deps);
    const handlers: { url?: (url: string) => void; finished?: () => void } = {};

    native.deps.addUrlOpenListener.mockImplementationOnce(async (handler) => {
      handlers.url = handler;

      return { remove: async () => undefined };
    });
    native.deps.addBrowserFinishedListener.mockImplementationOnce(async (handler) => {
      handlers.finished = handler;

      return { remove: async () => undefined };
    });

    const pending = adapter.beginOAuth(AUTHORIZE_URL);

    await flushPromises();

    // 해제가 늦은 플랫폼에서도 이미 끝난 대기에는 영향이 없다
    handlers.url?.(CALLBACK_URL);
    handlers.finished?.();
    handlers.url?.(`${OAUTH_MOBILE_REDIRECT_URL}?code=other`);
    await vi.advanceTimersByTimeAsync(MOBILE_OAUTH_TIMEOUT_MS);

    await expect(pending).resolves.toBe(CALLBACK_URL);
    expect(native.deps.closeBrowser).toHaveBeenCalledTimes(1);
  });

  it('허용되지 않은 인가 URL·서버 설정 없음은 브라우저를 열지 않고 거부한다', async () => {
    const native = createFakeNative();
    const adapter = createDeepLinkOAuthAdapter(native.deps);

    await expect(adapter.beginOAuth('https://evil.test/auth/v1/authorize')).rejects.toThrow(/[가-힣]/);
    await expect(adapter.beginOAuth('')).rejects.toThrow(/[가-힣]/);

    const unconfigured = createDeepLinkOAuthAdapter({ ...native.deps, supabaseOrigin: null });

    await expect(unconfigured.beginOAuth(AUTHORIZE_URL)).rejects.toThrow(/[가-힣]/);
    expect(native.deps.openBrowser).not.toHaveBeenCalled();
    expect(native.deps.addUrlOpenListener).not.toHaveBeenCalled();
    expect(native.deps.addBrowserFinishedListener).not.toHaveBeenCalled();
  });

  it('브라우저를 열지 못하면 리스너·타이머를 정리하고 한글 메시지로 reject한다', async () => {
    const native = createFakeNative();

    native.deps.openBrowser.mockRejectedValueOnce(new Error('native failure'));

    const adapter = createDeepLinkOAuthAdapter(native.deps);

    await expect(adapter.beginOAuth(AUTHORIZE_URL)).rejects.toThrow(OPEN_FAILED_MESSAGE);
    expect(native.countListeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
