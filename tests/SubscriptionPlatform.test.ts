import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { BillingRequestError } from '@shared/billing/BillingRequestError';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { hasSubscribeParam, stripSubscribeParam } from '@shared/billing/SubscribeIntent';
import { parseOAuthCallback } from '@shared/cloud/OAuthCallback';
import { OAuthCallbackKind } from '@shared/cloud/OAuthCallbackKind';
import {
  TERMS_FILE_NAME,
  buildSubscribePageUrl,
  buildTermsUrl,
  resolvePageTermsUrl,
} from '@shared/validation/PublicSiteUrl';
import {
  SUBSCRIBE_INTENT_STORAGE_KEY,
  captureBillingReturn,
  discardPendingBillingCallback,
  takePendingBillingCallback,
  takeSubscribeIntent,
} from '@renderer/cloud/BillingReturn';
import type { TossBillingAuthParams, TossPaymentsFactory } from '@web/TossBillingAdapter';
import {
  TOSS_BILLING_METHOD,
  TOSS_SDK_URL,
  createScriptTossSdkLoader,
  createTossBillingAdapter,
} from '@web/TossBillingAdapter';
import { AUTH_KEY, CUSTOMER_KEY } from './SubscriptionFakes';

const CLIENT_KEY = 'test_ck_ABCDEFGH1234567890';
const LOCATION = { origin: 'https://ridgeline.example', pathname: '/app/' };

const readRejection = async (promise: Promise<unknown>): Promise<BillingRequestError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof BillingRequestError) {
      return error;
    }

    throw error;
  }

  throw new Error('reject 하지 않았습니다');
};

describe('BillingReturn — 앱 시작 시 결제 쿼리 정리', () => {
  afterEach(() => {
    // 모듈에 남은 결과·표지를 비운다 (운영 코드에 테스트용 초기화를 두지 않는다)
    takePendingBillingCallback();
    takeSubscribeIntent();
  });

  it('로그인이 풀린 채 돌아오면 결과를 바로 버린다 — 성공이었으면 true, 이후 꺼낼 결과는 없다', () => {
    const capture = (url: string) => {
      captureBillingReturn({ getCurrentUrl: () => url, replaceUrl: vi.fn(), intentStorage: null });
    };

    capture(`https://ridgeline.example/?billing=success&interval=MONTH&authKey=${AUTH_KEY}&customerKey=${CUSTOMER_KEY}`);

    expect(discardPendingBillingCallback()).toBe(true);
    expect(takePendingBillingCallback()).toBeNull();

    capture('https://ridgeline.example/?billing=fail&interval=MONTH&code=REJECT_CARD_COMPANY');

    expect(discardPendingBillingCallback()).toBe(false);
    expect(takePendingBillingCallback()).toBeNull();
    expect(discardPendingBillingCallback()).toBe(false);
  });

  it('새 페이지(모듈을 새로 불러옴)에서도 탭 저장소의 표지로 subscribe 의도를 꺼낸다', async () => {
    const storage = new Map<string, string>([[SUBSCRIBE_INTENT_STORAGE_KEY, '1']]);

    vi.resetModules();

    const fresh = await import('@renderer/cloud/BillingReturn');

    fresh.captureBillingReturn({
      getCurrentUrl: () => 'https://ridgeline.example/',
      replaceUrl: vi.fn(),
      intentStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => {
          storage.set(key, value);
        },
        removeItem: (key) => {
          storage.delete(key);
        },
      },
    });

    expect(fresh.takeSubscribeIntent()).toBe(true);
    expect(storage.size).toBe(0);
    expect(fresh.takeSubscribeIntent()).toBe(false);
  });

  it('성공 주소의 authKey 등을 주소에서 지우고(다른 쿼리·해시 유지) 결과는 한 번만 꺼낸다', () => {
    const replaceUrl = vi.fn();

    captureBillingReturn({
      getCurrentUrl: () =>
        `https://ridgeline.example/app/?keep=1&billing=success&interval=MONTH&authKey=${AUTH_KEY}&customerKey=${CUSTOMER_KEY}#top`,
      replaceUrl,
      intentStorage: null,
    });

    expect(replaceUrl).toHaveBeenCalledWith('https://ridgeline.example/app/?keep=1#top');
    expect(takePendingBillingCallback()).toMatchObject({ authKey: AUTH_KEY, interval: PlanInterval.MONTH });
    expect(takePendingBillingCallback()).toBeNull();
  });

  it('실패 주소의 토스 code를 지워 OAuth 콜백으로 오인되지 않게 한다', () => {
    const failUrl = 'https://ridgeline.example/?billing=fail&interval=YEAR&code=PAY_PROCESS_CANCELED&message=x';
    let currentUrl = failUrl;

    // 정리하지 않으면 OAuth 해석이 토스 code를 로그인 code로 본다
    expect(parseOAuthCallback(failUrl).kind).toBe(OAuthCallbackKind.CODE);

    captureBillingReturn({
      getCurrentUrl: () => currentUrl,
      replaceUrl: (url) => {
        currentUrl = url;
      },
      intentStorage: null,
    });

    expect(currentUrl).toBe('https://ridgeline.example/');
    expect(parseOAuthCallback(currentUrl).kind).toBe(OAuthCallbackKind.NONE);
  });

  it('두 번 불러도(StrictMode) 앞서 읽은 결과를 덮지 않고 주소도 다시 바꾸지 않는다', () => {
    let currentUrl = `https://ridgeline.example/?billing=success&interval=YEAR&authKey=${AUTH_KEY}&customerKey=${CUSTOMER_KEY}`;
    const replaceUrl = vi.fn((url: string) => {
      currentUrl = url;
    });
    const dependencies = { getCurrentUrl: () => currentUrl, replaceUrl, intentStorage: null };

    captureBillingReturn(dependencies);
    captureBillingReturn(dependencies);

    expect(replaceUrl).toHaveBeenCalledTimes(1);
    expect(takePendingBillingCallback()).toMatchObject({ authKey: AUTH_KEY });
  });

  it('결제 쿼리가 없으면 주소를 건드리지 않는다. OAuth code는 남긴다', () => {
    const replaceUrl = vi.fn();

    captureBillingReturn({ getCurrentUrl: () => 'https://ridgeline.example/?code=abc', replaceUrl, intentStorage: null });

    expect(replaceUrl).not.toHaveBeenCalled();
    expect(takePendingBillingCallback()).toBeNull();
  });

  it('주소를 읽지 못해도 던지지 않는다', () => {
    expect(() =>
      captureBillingReturn({
        getCurrentUrl: () => {
          throw new Error('x');
        },
        replaceUrl: vi.fn(),
        intentStorage: null,
      }),
    ).not.toThrow();
  });

  it('`subscribe=1`은 지우고 탭 저장소에 표지를 남겼다가 한 번만 꺼낸다', () => {
    const storage = new Map<string, string>();
    const replaceUrl = vi.fn();

    captureBillingReturn({
      getCurrentUrl: () => 'https://ridgeline.example/?subscribe=1',
      replaceUrl,
      intentStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => {
          storage.set(key, value);
        },
        removeItem: (key) => {
          storage.delete(key);
        },
      },
    });

    expect(replaceUrl).toHaveBeenCalledWith('https://ridgeline.example/');
    expect(storage.get(SUBSCRIBE_INTENT_STORAGE_KEY)).toBe('1');
    expect(takeSubscribeIntent()).toBe(true);
    expect(takeSubscribeIntent()).toBe(false);
  });

  it('저장소를 쓸 수 없어도 이 페이지 동안은 표지를 기억한다', () => {
    captureBillingReturn({
      getCurrentUrl: () => 'https://ridgeline.example/?subscribe=1',
      replaceUrl: vi.fn(),
      intentStorage: {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
        removeItem: () => {
          throw new Error('blocked');
        },
      },
    });

    expect(takeSubscribeIntent()).toBe(true);
  });
});

describe('SubscribeIntent', () => {
  it('subscribe=1만 표지로 보고 그 쿼리만 지운다', () => {
    expect(hasSubscribeParam('https://a.app/?subscribe=1')).toBe(true);
    expect(hasSubscribeParam('https://a.app/?subscribe=0')).toBe(false);
    expect(hasSubscribeParam('not a url')).toBe(false);
    expect(stripSubscribeParam('https://a.app/x?subscribe=1&k=v#h')).toBe('https://a.app/x?k=v#h');
    expect(stripSubscribeParam('https://a.app/')).toBe('https://a.app/');
  });
});

describe('PublicSiteUrl — 약관·구독 화면 주소', () => {
  it('데스크탑 약관 주소는 공개 웹 주소 아래 Terms.html (처리방침과 같은 규칙)', () => {
    expect(TERMS_FILE_NAME).toBe('Terms.html');
    expect(buildTermsUrl('https://ridgeline.example.app')).toBe('https://ridgeline.example.app/Terms.html');
    expect(buildTermsUrl(' https://a.app/sub ')).toBe('https://a.app/sub/Terms.html');
    expect(buildTermsUrl('http://a.app')).toBeNull();
    expect(buildTermsUrl('https://a.app/?x=1')).toBeNull();
    expect(buildTermsUrl(undefined)).toBeNull();
  });

  it('웹 약관 주소는 앱 페이지(/app/) 기준 사이트 루트의 Terms.html', () => {
    expect(resolvePageTermsUrl('https://ridgeline.example.app/app/?billing=success')).toBe(
      'https://ridgeline.example.app/Terms.html',
    );
    expect(resolvePageTermsUrl('nope')).toBeNull();
  });

  it('구독 화면 주소는 `<공개 웹 주소>/app/?subscribe=1`, 잘못된 값이면 null', () => {
    expect(buildSubscribePageUrl('https://ridgeline.example.app')).toBe('https://ridgeline.example.app/app/?subscribe=1');
    expect(buildSubscribePageUrl('https://a.app/sub/')).toBe('https://a.app/sub/app/?subscribe=1');
    expect(buildSubscribePageUrl('https://user:pw@a.app')).toBeNull();
    expect(buildSubscribePageUrl('https://a.app/#x')).toBeNull();
    expect(buildSubscribePageUrl('')).toBeNull();
    expect(buildSubscribePageUrl(42)).toBeNull();
  });
});

/** requestBillingAuth를 기록하는 가짜 SDK */
const createFakeSdk = (onRequest: (params: TossBillingAuthParams) => Promise<unknown> = async () => undefined) => {
  const requests: Array<{ clientKey: string; customerKey: string; params: TossBillingAuthParams }> = [];
  const factory: TossPaymentsFactory = (clientKey) => ({
    payment: ({ customerKey }) => ({
      requestBillingAuth: async (params) => {
        requests.push({ clientKey, customerKey, params });

        return onRequest(params);
      },
    }),
  });

  return { factory, requests };
};

describe('TossBillingAdapter (웹 결제창)', () => {
  it('클라이언트 키가 맞으면 IN_APP·준비됨, 아니면 준비 안 됨 (시크릿·결제위젯 키 포함)', () => {
    const loadSdk = vi.fn();

    for (const [clientKey, isReady] of [
      [CLIENT_KEY, true],
      ['live_ck_ABCDEFGH1234567890', true],
      [undefined, false],
      ['', false],
      ['test_gck_ABCDEFGH1234567890', false],
      ['test_sk_ABCDEFGH1234567890', false],
    ] as const) {
      const adapter = createTossBillingAdapter({ clientKey, getLocation: () => LOCATION, loadSdk });

      expect(adapter.getBillingCheckout()).toEqual({
        mode: BillingCheckoutMode.IN_APP,
        isReady,
        subscribePageUrl: null,
      });
    }

    // 결제를 시작하기 전에는 SDK를 불러오지 않는다
    expect(loadSdk).not.toHaveBeenCalled();
  });

  it('준비되지 않았으면 SDK를 불러오지 않고 NOT_CONFIGURED', async () => {
    const loadSdk = vi.fn();
    const adapter = createTossBillingAdapter({ clientKey: undefined, getLocation: () => LOCATION, loadSdk });
    const error = await readRejection(
      adapter.requestBillingAuth({
        customerKey: CUSTOMER_KEY,
        interval: PlanInterval.MONTH,
        customerEmail: null,
        customerName: null,
      }),
    );

    expect(error.code).toBe(BillingErrorCode.NOT_CONFIGURED);
    expect(loadSdk).not.toHaveBeenCalled();
  });

  it("method 'CARD'와 현재 origin + pathname 기반 성공·실패 주소로 결제창을 연다", async () => {
    const sdk = createFakeSdk();
    const adapter = createTossBillingAdapter({
      clientKey: ` ${CLIENT_KEY} `,
      getLocation: () => LOCATION,
      loadSdk: async () => sdk.factory,
    });

    await adapter.requestBillingAuth({
      customerKey: CUSTOMER_KEY,
      interval: PlanInterval.YEAR,
      customerEmail: 'a@example.com',
      customerName: '김등산',
    });

    expect(TOSS_BILLING_METHOD).toBe('CARD');
    expect(sdk.requests).toEqual([
      {
        clientKey: CLIENT_KEY,
        customerKey: CUSTOMER_KEY,
        params: {
          method: 'CARD',
          successUrl: 'https://ridgeline.example/app/?billing=success&interval=YEAR',
          failUrl: 'https://ridgeline.example/app/?billing=fail&interval=YEAR',
          customerEmail: 'a@example.com',
          customerName: '김등산',
        },
      },
    ]);
  });

  it('이메일·이름이 없으면 넘기지 않고, 이름은 100자로 자른다', async () => {
    const sdk = createFakeSdk();
    const adapter = createTossBillingAdapter({
      clientKey: CLIENT_KEY,
      getLocation: () => LOCATION,
      loadSdk: async () => sdk.factory,
    });

    await adapter.requestBillingAuth({
      customerKey: CUSTOMER_KEY,
      interval: PlanInterval.MONTH,
      customerEmail: null,
      customerName: '가'.repeat(150),
    });

    expect(sdk.requests[0]?.params.customerEmail).toBeUndefined();
    expect(sdk.requests[0]?.params.customerName).toHaveLength(100);
  });

  it('customerKey 형식이 틀리면 결제창을 열지 않는다', async () => {
    const sdk = createFakeSdk();
    const adapter = createTossBillingAdapter({
      clientKey: CLIENT_KEY,
      getLocation: () => LOCATION,
      loadSdk: async () => sdk.factory,
    });
    const error = await readRejection(
      adapter.requestBillingAuth({
        customerKey: 'bad key',
        interval: PlanInterval.MONTH,
        customerEmail: null,
        customerName: null,
      }),
    );

    expect(error.code).toBe(BillingErrorCode.INVALID_REQUEST);
    expect(sdk.requests).toHaveLength(0);
  });

  it('SDK 오류: 사용자 취소는 USER_CANCELED, 그 밖은 PAYMENT_FAILED, SDK를 못 불러오면 NETWORK (원문·키 미포함)', async () => {
    const request = {
      customerKey: CUSTOMER_KEY,
      interval: PlanInterval.MONTH,
      customerEmail: null,
      customerName: null,
    };
    const create = (onRequest: () => Promise<unknown>) =>
      createTossBillingAdapter({
        clientKey: CLIENT_KEY,
        getLocation: () => LOCATION,
        loadSdk: async () => createFakeSdk(onRequest).factory,
      });

    const canceled = await readRejection(
      create(async () => Promise.reject(Object.assign(new Error('취소되었습니다.'), { code: 'USER_CANCEL' }))).requestBillingAuth(request),
    );
    const failed = await readRejection(
      create(async () => Promise.reject(Object.assign(new Error(`raw ${CUSTOMER_KEY}`), { code: 'INVALID_CARD' }))).requestBillingAuth(request),
    );
    const notLoaded = await readRejection(
      createTossBillingAdapter({
        clientKey: CLIENT_KEY,
        getLocation: () => LOCATION,
        loadSdk: async () => Promise.reject(new Error('load failed')),
      }).requestBillingAuth(request),
    );

    expect(canceled.code).toBe(BillingErrorCode.USER_CANCELED);
    expect(failed.code).toBe(BillingErrorCode.PAYMENT_FAILED);
    expect(failed.message).not.toContain(CUSTOMER_KEY);
    expect(failed.message).not.toContain(CLIENT_KEY);
    expect(notLoaded.code).toBe(BillingErrorCode.NETWORK);
  });
});

/** script 요소를 흉내 낸다 (load·error 이벤트를 테스트가 일으킨다) */
const createScriptHost = () => {
  const scripts: Array<{
    src: string;
    async: boolean;
    listeners: Map<string, () => void>;
    removed: boolean;
  }> = [];
  const scope: Record<string, unknown> = {};
  const document = {
    head: {
      append: () => undefined,
    },
    createElement: () => {
      const script = {
        src: '',
        async: false,
        listeners: new Map<string, () => void>(),
        removed: false,
        addEventListener: (type: string, listener: () => void) => {
          script.listeners.set(type, listener);
        },
        remove: () => {
          script.removed = true;
        },
      };

      scripts.push(script);

      return script;
    },
  };

  return { scripts, scope, document: document as unknown as Pick<Document, 'createElement' | 'head'> };
};

describe('createScriptTossSdkLoader (SDK는 필요할 때만)', () => {
  it('처음 부를 때 공식 SDK 주소의 스크립트를 한 번만 붙이고 TossPayments를 돌려준다', async () => {
    const host = createScriptHost();
    const loader = createScriptTossSdkLoader({ document: host.document, scope: host.scope });

    expect(host.scripts).toHaveLength(0);

    const first = loader();
    const second = loader();

    expect(host.scripts).toHaveLength(1);
    expect(host.scripts[0]).toMatchObject({ src: TOSS_SDK_URL, async: true });
    expect(TOSS_SDK_URL).toBe('https://js.tosspayments.com/v2/standard');

    const factory = createFakeSdk().factory;

    host.scope.TossPayments = factory;
    host.scripts[0]?.listeners.get('load')?.();

    await expect(first).resolves.toBe(factory);
    await expect(second).resolves.toBe(factory);
  });

  it('불러오기에 실패하면 다음 호출에서 다시 붙인다', async () => {
    const host = createScriptHost();
    const loader = createScriptTossSdkLoader({ document: host.document, scope: host.scope });
    const first = loader();

    host.scripts[0]?.listeners.get('error')?.();
    await expect(first).rejects.toThrow();

    const second = loader();

    expect(host.scripts).toHaveLength(2);
    host.scope.TossPayments = createFakeSdk().factory;
    host.scripts[1]?.listeners.get('load')?.();
    await expect(second).resolves.toBeTypeOf('function');
  });

  it('스크립트가 열렸지만 TossPayments가 없으면 실패로 보고 스크립트를 뗀다', async () => {
    const host = createScriptHost();
    const loader = createScriptTossSdkLoader({ document: host.document, scope: host.scope });
    const pending = loader();

    host.scripts[0]?.listeners.get('load')?.();

    await expect(pending).rejects.toThrow();
    expect(host.scripts[0]?.removed).toBe(true);
  });
});
