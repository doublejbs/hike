import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { PlanInterval } from '@shared/billing/PlanInterval';
import type { HikeApi } from '@shared/ipc/HikeApi';
import { CUSTOMER_KEY } from './SubscriptionFakes';

const exposedApis = vi.hoisted((): Record<string, unknown>[] => []);
const invokedChannels = vi.hoisted((): unknown[][] => []);

vi.mock('@shared/service/HikeDataGateway', () => ({ createHikeDataGateway: () => ({}) }));

vi.mock('electron', () => ({
  ipcRenderer: {
    invoke: async (...args: unknown[]) => {
      invokedChannels.push(args);

      return undefined;
    },
  },
  contextBridge: {
    exposeInMainWorld: (_key: string, api: Record<string, unknown>) => {
      exposedApis.push(api);
    },
  },
}));

const readPreloadApi = async (): Promise<HikeApi> => {
  await import('../src/preload/Preload');

  return exposedApis[0] as unknown as HikeApi;
};

describe('데스크탑 preload — 구독 결제 (결제창을 앱 안에서 열지 않는다)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('공개 웹 주소가 있으면 EXTERNAL_SITE·`?subscribe=1` 주소, 약관은 <값>/Terms.html', async () => {
    const api = await readPreloadApi();

    vi.stubEnv('VITE_PUBLIC_SITE_URL', 'https://ridgeline.example.app/');

    expect(api.getBillingCheckout()).toEqual({
      mode: BillingCheckoutMode.EXTERNAL_SITE,
      isReady: true,
      subscribePageUrl: 'https://ridgeline.example.app/?subscribe=1',
    });
    expect(api.getTermsUrl()).toBe('https://ridgeline.example.app/Terms.html');
  });

  it('공개 웹 주소가 없거나 잘못되면 준비 안 됨·약관 링크 없음', async () => {
    const api = await readPreloadApi();

    for (const value of ['', 'http://ridgeline.example.app']) {
      vi.stubEnv('VITE_PUBLIC_SITE_URL', value);

      expect(api.getBillingCheckout()).toEqual({
        mode: BillingCheckoutMode.EXTERNAL_SITE,
        isReady: false,
        subscribePageUrl: null,
      });
      expect(api.getTermsUrl()).toBeNull();
    }
  });

  it('requestBillingAuth는 IPC 없이 NOT_CONFIGURED로 reject 한다', async () => {
    const api = await readPreloadApi();
    const before = invokedChannels.length;

    await expect(
      api.requestBillingAuth({
        customerKey: CUSTOMER_KEY,
        interval: PlanInterval.MONTH,
        customerEmail: null,
        customerName: null,
        customerPhone: null,
      }),
    ).rejects.toMatchObject({ code: BillingErrorCode.NOT_CONFIGURED });
    expect(invokedChannels).toHaveLength(before);
  });
});

describe('웹 HikeApi — 구독 결제', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('IN_APP 결제 방식과 현재 페이지 기준 약관 주소를 준다 (시작 시 SDK를 불러오지 않는다)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { createWebHikeApi } = await import('@web/WebHikeApi');
    const api = await createWebHikeApi();

    vi.stubGlobal('window', { location: { href: 'https://ridgeline.example.app/?subscribe=1' } });

    expect(api.getBillingCheckout().mode).toBe(BillingCheckoutMode.IN_APP);
    expect(api.getBillingCheckout().subscribePageUrl).toBeNull();
    expect(api.getTermsUrl()).toBe('https://ridgeline.example.app/Terms.html');
  });
});
