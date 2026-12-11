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
import type { PortOneIssueBillingKeyRequest, PortOneSdk } from '@web/PortOneBillingAdapter';
import {
  PORTONE_BILLING_KEY_METHOD,
  PORTONE_SDK_URL,
  createPortOneBillingAdapter,
  createScriptPortOneSdkLoader,
} from '@web/PortOneBillingAdapter';
import { BILLING_KEY, CUSTOMER_KEY } from './SubscriptionFakes';

const STORE_ID = 'store-11111111-2222-3333-4444-555555555555';
const CHANNEL_KEY = 'channel-key-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const ISSUE_UUID = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const RETURN_BASE = `billing=return&interval=MONTH&customerKey=${CUSTOMER_KEY}`;

const createLocation = () => ({ origin: 'https://ridgeline.example', pathname: '/app/', assign: vi.fn() });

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

    capture(`https://ridgeline.example/?${RETURN_BASE}&billingKey=${BILLING_KEY}`);

    expect(discardPendingBillingCallback()).toBe(true);
    expect(takePendingBillingCallback()).toBeNull();

    capture(`https://ridgeline.example/?${RETURN_BASE}&billingKey=${BILLING_KEY}&code=FAILURE_TYPE_PG`);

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

  it('성공 주소의 billingKey 등을 주소에서 지우고(다른 쿼리·해시 유지) 결과는 한 번만 꺼낸다', () => {
    const replaceUrl = vi.fn();

    captureBillingReturn({
      getCurrentUrl: () =>
        `https://ridgeline.example/app/?keep=1&${RETURN_BASE}&billingKey=${BILLING_KEY}#top`,
      replaceUrl,
      intentStorage: null,
    });

    expect(replaceUrl).toHaveBeenCalledWith('https://ridgeline.example/app/?keep=1#top');
    expect(takePendingBillingCallback()).toMatchObject({ billingKey: BILLING_KEY, interval: PlanInterval.MONTH });
    expect(takePendingBillingCallback()).toBeNull();
  });

  it('실패 주소의 포트원 code를 지워 OAuth 콜백으로 오인되지 않게 한다', () => {
    const failUrl = `https://ridgeline.example/?${RETURN_BASE}&billingKey=${BILLING_KEY}&code=FAILURE_TYPE_PG&message=x&pgCode=1&pgMessage=y`;
    let currentUrl = failUrl;

    // 정리하지 않으면 OAuth 해석이 포트원 code를 로그인 code로 본다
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
    let currentUrl = `https://ridgeline.example/?billing=return&interval=YEAR&customerKey=${CUSTOMER_KEY}&billingKey=${BILLING_KEY}`;
    const replaceUrl = vi.fn((url: string) => {
      currentUrl = url;
    });
    const dependencies = { getCurrentUrl: () => currentUrl, replaceUrl, intentStorage: null };

    captureBillingReturn(dependencies);
    captureBillingReturn(dependencies);

    expect(replaceUrl).toHaveBeenCalledTimes(1);
    expect(takePendingBillingCallback()).toMatchObject({ billingKey: BILLING_KEY });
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

  it('웹 약관 주소는 현재 페이지 기준 ./Terms.html', () => {
    expect(resolvePageTermsUrl('https://ridgeline.example.app/?billing=return')).toBe(
      'https://ridgeline.example.app/Terms.html',
    );
    expect(resolvePageTermsUrl('nope')).toBeNull();
  });

  it('구독 화면 주소는 `<공개 웹 주소>/?subscribe=1`, 잘못된 값이면 null', () => {
    expect(buildSubscribePageUrl('https://ridgeline.example.app')).toBe('https://ridgeline.example.app/?subscribe=1');
    expect(buildSubscribePageUrl('https://a.app/sub/')).toBe('https://a.app/sub/?subscribe=1');
    expect(buildSubscribePageUrl('https://user:pw@a.app')).toBeNull();
    expect(buildSubscribePageUrl('https://a.app/#x')).toBeNull();
    expect(buildSubscribePageUrl('')).toBeNull();
    expect(buildSubscribePageUrl(42)).toBeNull();
  });
});

/** requestIssueBillingKey를 기록하는 가짜 SDK */
const createFakeSdk = (onRequest: (request: PortOneIssueBillingKeyRequest) => Promise<unknown> = async () => undefined) => {
  const requests: PortOneIssueBillingKeyRequest[] = [];
  const sdk: PortOneSdk = {
    requestIssueBillingKey: async (request) => {
      requests.push(request);

      return onRequest(request);
    },
  };

  return { sdk, requests };
};

const MONTH_REQUEST = {
  customerKey: CUSTOMER_KEY,
  interval: PlanInterval.MONTH,
  customerEmail: null,
  customerName: null,
  customerPhone: null,
};

const createAdapter = (
  sdk: PortOneSdk,
  location = createLocation(),
  storeId: string | undefined = STORE_ID,
  channelKey: string | undefined = CHANNEL_KEY,
) =>
  createPortOneBillingAdapter({
    storeId,
    channelKey,
    getLocation: () => location,
    loadSdk: async () => sdk,
    createUuid: () => ISSUE_UUID,
  });

describe('PortOneBillingAdapter (웹 결제창)', () => {
  it('Store ID·채널 키가 모두 맞으면 IN_APP·준비됨, 아니면 준비 안 됨 (API Secret을 잘못 넣은 경우 포함)', () => {
    const loadSdk = vi.fn();

    for (const [storeId, channelKey, isReady] of [
      [STORE_ID, CHANNEL_KEY, true],
      [` ${STORE_ID} `, ` ${CHANNEL_KEY}\n`, true],
      [undefined, CHANNEL_KEY, false],
      [STORE_ID, undefined, false],
      ['', '', false],
      ['fake-portone-v2-api-secret-0123456789', CHANNEL_KEY, false],
      [STORE_ID, 'channel-key-xyz', false],
    ] as const) {
      const adapter = createPortOneBillingAdapter({
        storeId,
        channelKey,
        getLocation: createLocation,
        loadSdk,
        createUuid: () => ISSUE_UUID,
      });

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
    const adapter = createPortOneBillingAdapter({
      storeId: undefined,
      channelKey: undefined,
      getLocation: createLocation,
      loadSdk,
      createUuid: () => ISSUE_UUID,
    });
    const error = await readRejection(adapter.requestBillingAuth(MONTH_REQUEST));

    expect(error.code).toBe(BillingErrorCode.NOT_CONFIGURED);
    expect(loadSdk).not.toHaveBeenCalled();
  });

  it("billingKeyMethod 'CARD', 새 issueId, 현재 origin + pathname 기반 복귀 주소, forceRedirect로 발급창을 연다", async () => {
    const fake = createFakeSdk();
    const location = createLocation();
    const adapter = createPortOneBillingAdapter({
      storeId: ` ${STORE_ID} `,
      channelKey: CHANNEL_KEY,
      getLocation: () => location,
      loadSdk: async () => fake.sdk,
      createUuid: () => ISSUE_UUID,
    });

    // 가짜 SDK는 응답 없이(undefined) 끝난다 — 결과를 알 수 없으므로 PAYMENT_FAILED로 reject 한다
    const error = await readRejection(
      adapter.requestBillingAuth({
        customerKey: CUSTOMER_KEY,
        interval: PlanInterval.YEAR,
        customerEmail: ' a@example.com ',
        customerName: '김등산',
        customerPhone: '01012345678',
      }),
    );

    expect(error.code).toBe(BillingErrorCode.PAYMENT_FAILED);

    expect(PORTONE_BILLING_KEY_METHOD).toBe('CARD');
    expect(fake.requests).toEqual([
      {
        storeId: STORE_ID,
        channelKey: CHANNEL_KEY,
        billingKeyMethod: 'CARD',
        issueId: '0190a1b2c3d47e5f8a9b0c1d2e3f4a5b',
        issueName: 'Trail Studio Plus 연 구독',
        displayAmount: 49000,
        currency: 'KRW',
        customer: { customerId: CUSTOMER_KEY, email: 'a@example.com', fullName: '김등산', phoneNumber: '01012345678' },
        redirectUrl: `https://ridgeline.example/app/?billing=return&interval=YEAR&customerKey=${CUSTOMER_KEY}`,
        forceRedirect: true,
      },
    ]);
    expect(location.assign).not.toHaveBeenCalled();
  });

  it('이름이 없으면 이메일 앞부분을 구매자 이름으로 넘긴다', async () => {
    const fake = createFakeSdk();

    await readRejection(createAdapter(fake.sdk).requestBillingAuth({ ...MONTH_REQUEST, customerEmail: 'hiker@example.com' }));

    expect(fake.requests[0]?.customer.fullName).toBe('hiker');
  });

  it('이메일·휴대폰이 없으면 넘기지 않고, 이름은 100자로 자른다', async () => {
    const fake = createFakeSdk();

    await readRejection(createAdapter(fake.sdk).requestBillingAuth({ ...MONTH_REQUEST, customerName: '가'.repeat(150) }));

    expect(fake.requests[0]?.customer.email).toBeUndefined();
    expect(fake.requests[0]?.customer.phoneNumber).toBeUndefined();
    expect(fake.requests[0]?.customer.fullName).toHaveLength(100);
  });

  it('customerKey 형식이 틀리면 발급창을 열지 않는다', async () => {
    const fake = createFakeSdk();
    const error = await readRejection(createAdapter(fake.sdk).requestBillingAuth({ ...MONTH_REQUEST, customerKey: 'bad key' }));

    expect(error.code).toBe(BillingErrorCode.INVALID_REQUEST);
    expect(fake.requests).toHaveLength(0);
  });

  it('이동 없이 billingKey로 끝나면 같은 복귀 주소에 billingKey를 붙여 이동한다', async () => {
    const location = createLocation();
    const fake = createFakeSdk(async () => ({ billingKey: BILLING_KEY }));

    await createAdapter(fake.sdk, location).requestBillingAuth(MONTH_REQUEST);

    expect(location.assign).toHaveBeenCalledWith(`https://ridgeline.example/app/?${RETURN_BASE}&billingKey=${BILLING_KEY}`);
  });

  it('이동 없이 code로 끝나면 billingKey가 함께 와도 PAYMENT_FAILED로 reject 하고 이동하지 않는다 (원문·키 미포함)', async () => {
    const location = createLocation();
    const fake = createFakeSdk(async () => ({
      code: 'FAILURE_TYPE_PG',
      message: `raw ${CUSTOMER_KEY}`,
      billingKey: BILLING_KEY,
    }));
    const error = await readRejection(createAdapter(fake.sdk, location).requestBillingAuth(MONTH_REQUEST));

    expect(error.code).toBe(BillingErrorCode.PAYMENT_FAILED);
    expect(error.message).not.toContain(CUSTOMER_KEY);
    expect(error.message).not.toContain(BILLING_KEY);
    expect(location.assign).not.toHaveBeenCalled();
  });

  it('응답이 없거나(undefined) code·billingKey가 모두 없으면 PAYMENT_FAILED로 reject 하고 이동하지 않는다', async () => {
    for (const response of [undefined, null, 'x', {}, { code: null }, { billingKey: '' }, { billingKey: 'a'.repeat(201) }]) {
      const location = createLocation();
      const error = await readRejection(
        createAdapter(createFakeSdk(async () => response).sdk, location).requestBillingAuth(MONTH_REQUEST),
      );

      expect(error.code).toBe(BillingErrorCode.PAYMENT_FAILED);
      expect(location.assign).not.toHaveBeenCalled();
    }
  });

  it('SDK가 던지면 PAYMENT_FAILED, SDK를 못 불러오면 NETWORK (원문·키 미포함)', async () => {
    const failed = await readRejection(
      createAdapter(
        createFakeSdk(async () => Promise.reject(Object.assign(new Error(`raw ${CUSTOMER_KEY}`), { code: 'INVALID_CARD' }))).sdk,
      ).requestBillingAuth(MONTH_REQUEST),
    );
    const notLoaded = await readRejection(
      createPortOneBillingAdapter({
        storeId: STORE_ID,
        channelKey: CHANNEL_KEY,
        getLocation: createLocation,
        loadSdk: async () => Promise.reject(new Error('load failed')),
        createUuid: () => ISSUE_UUID,
      }).requestBillingAuth(MONTH_REQUEST),
    );

    expect(failed.code).toBe(BillingErrorCode.PAYMENT_FAILED);
    expect(failed.message).not.toContain(CUSTOMER_KEY);
    expect(failed.message).not.toContain(STORE_ID);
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

describe('createScriptPortOneSdkLoader (SDK는 필요할 때만)', () => {
  it('처음 부를 때 공식 SDK 주소의 스크립트를 한 번만 붙이고 PortOne을 돌려준다', async () => {
    const host = createScriptHost();
    const loader = createScriptPortOneSdkLoader({ document: host.document, scope: host.scope });

    expect(host.scripts).toHaveLength(0);

    const first = loader();
    const second = loader();

    expect(host.scripts).toHaveLength(1);
    expect(host.scripts[0]).toMatchObject({ src: PORTONE_SDK_URL, async: true });
    expect(PORTONE_SDK_URL).toBe('https://cdn.portone.io/v2/browser-sdk.js');

    const { sdk } = createFakeSdk();

    host.scope.PortOne = sdk;
    host.scripts[0]?.listeners.get('load')?.();

    await expect(first).resolves.toBe(sdk);
    await expect(second).resolves.toBe(sdk);
  });

  it('이미 PortOne이 있으면 스크립트를 붙이지 않는다', async () => {
    const host = createScriptHost();
    const { sdk } = createFakeSdk();

    host.scope.PortOne = sdk;

    await expect(createScriptPortOneSdkLoader({ document: host.document, scope: host.scope })()).resolves.toBe(sdk);
    expect(host.scripts).toHaveLength(0);
  });

  it('불러오기에 실패하면 다음 호출에서 다시 붙인다', async () => {
    const host = createScriptHost();
    const loader = createScriptPortOneSdkLoader({ document: host.document, scope: host.scope });
    const first = loader();

    host.scripts[0]?.listeners.get('error')?.();
    await expect(first).rejects.toThrow();

    const second = loader();

    expect(host.scripts).toHaveLength(2);
    host.scope.PortOne = createFakeSdk().sdk;
    host.scripts[1]?.listeners.get('load')?.();
    await expect(second).resolves.toHaveProperty('requestIssueBillingKey');
  });

  it('스크립트가 열렸지만 PortOne이 없으면 실패로 보고 스크립트를 뗀다', async () => {
    const host = createScriptHost();
    const loader = createScriptPortOneSdkLoader({ document: host.document, scope: host.scope });
    const pending = loader();

    host.scripts[0]?.listeners.get('load')?.();

    await expect(pending).rejects.toThrow();
    expect(host.scripts[0]?.removed).toBe(true);
  });
});
