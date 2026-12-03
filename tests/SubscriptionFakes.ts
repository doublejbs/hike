import { vi } from 'vitest';
import type { BillingCheckout } from '@shared/billing/BillingCheckout';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import type { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { BillingRequestError } from '@shared/billing/BillingRequestError';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { SubscriptionStatus } from '@shared/billing/SubscriptionStatus';
import type { BillingGateway } from '@renderer/cloud/BillingGateway';
import type { BillingPlatform } from '@renderer/cloud/SubscriptionService';

/** 형식에 맞는 가짜 customerKey (22–50자) */
export const CUSTOMER_KEY = 'ck_customer_0123456789abcdef';
/** 가짜 authKey — 어떤 오류 메시지·스토어에도 남으면 안 된다 */
export const AUTH_KEY = 'bln_secret_auth_key_value_42';

/** 먼 미래에 끝나는 기간 (구독자) */
export const FUTURE_END = '2999-01-01T00:00:00.000Z';
export const PAST_END = '2000-02-01T00:00:00.000Z';

/** subscriptions 행 (snake_case) */
export const createSubscriptionRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  plan_interval: PlanInterval.MONTH,
  status: SubscriptionStatus.ACTIVE,
  current_period_start: '2026-01-01T00:00:00.000Z',
  current_period_end: FUTURE_END,
  next_charge_at: FUTURE_END,
  card_issuer_code: '61',
  card_number_masked: '43301234****123*',
  ...overrides,
});

/** 호출을 기록하고 다음 호출을 실패시킬 수 있는 결제 게이트웨이 */
export const createFakeBillingGateway = () => {
  const failures = new Map<string, BillingErrorCode>();

  const run = async (name: string): Promise<void> => {
    const code = failures.get(name);

    if (code !== undefined) {
      failures.delete(name);
      throw new BillingRequestError(code);
    }
  };

  const gateway = {
    prepare: vi.fn(async () => {
      await run('prepare');

      return { customerKey: CUSTOMER_KEY };
    }),
    confirm: vi.fn(async () => {
      await run('confirm');
    }),
    cancel: vi.fn(async () => {
      await run('cancel');
    }),
    resume: vi.fn(async () => {
      await run('resume');
    }),
  } satisfies BillingGateway;

  return {
    gateway,
    failNext: (name: keyof BillingGateway, code: BillingErrorCode) => {
      failures.set(name, code);
    },
  };
};

/** 가짜 플랫폼 (웹: IN_APP, 데스크탑: EXTERNAL_SITE) */
export const createFakePlatform = (checkout: Partial<BillingCheckout> = {}) =>
  ({
    getBillingCheckout: vi.fn(() => ({
      mode: BillingCheckoutMode.IN_APP,
      isReady: true,
      subscribePageUrl: null,
      ...checkout,
    })),
    requestBillingAuth: vi.fn(async () => undefined),
    openExternal: vi.fn(async () => undefined),
  }) satisfies BillingPlatform;
