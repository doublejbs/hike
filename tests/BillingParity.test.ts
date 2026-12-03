import { describe, expect, it } from 'vitest';
import { BillingFunction as ClientFunction } from '@renderer/cloud/BillingFunction';
import { BillingErrorCode as ClientErrorCode } from '@shared/billing/BillingErrorCode';
import {
  resolveOrderName as resolveClientOrderName,
  resolvePrice as resolveClientPrice,
} from '@shared/billing/BillingPricing';
import { isValidCustomerKey as isValidClientCustomerKey } from '@shared/billing/CustomerKeyRule';
import {
  ACTIVE_RENEWAL_GRACE_MS as CLIENT_ACTIVE_GRACE_MS,
  PAST_DUE_GRACE_MS as CLIENT_PAST_DUE_GRACE_MS,
} from '@shared/billing/Entitlement';
import { PlanInterval as ClientPlanInterval } from '@shared/billing/PlanInterval';
import { SubscriptionStatus as ClientStatus } from '@shared/billing/SubscriptionStatus';
import { BillingErrorCode as ServerErrorCode } from '../supabase/functions/_shared/BillingErrorCode.ts';
import {
  resolveOrderName as resolveServerOrderName,
  resolvePrice as resolveServerPrice,
} from '../supabase/functions/_shared/BillingPricing.ts';
import { BillingFunctionName } from '../supabase/functions/_shared/BillingFunctionName.ts';
import { isValidCustomerKey as isValidServerCustomerKey } from '../supabase/functions/_shared/CustomerKeyRule.ts';
import { PlanInterval as ServerPlanInterval } from '../supabase/functions/_shared/PlanInterval.ts';
import {
  ACTIVE_RENEWAL_GRACE_MS as SERVER_ACTIVE_GRACE_MS,
  PAST_DUE_GRACE_MS as SERVER_PAST_DUE_GRACE_MS,
} from '../supabase/functions/_shared/RenewalDecision.ts';
import { SubscriptionStatus as ServerStatus } from '../supabase/functions/_shared/SubscriptionStatus.ts';

/** enum 객체를 키→값 목록으로 (정렬해 순서와 무관하게 비교) */
const toEntries = (value: Record<string, string>): string[][] =>
  Object.entries(value).sort(([left], [right]) => left.localeCompare(right));

describe('클라이언트·서버 사본 일치', () => {
  it('enum 이름과 값이 같다', () => {
    expect(toEntries(ServerPlanInterval)).toEqual(toEntries(ClientPlanInterval));
    expect(toEntries(ServerStatus)).toEqual(toEntries(ClientStatus));
    expect(toEntries(ServerErrorCode)).toEqual(toEntries(ClientErrorCode));
  });

  it('클라이언트가 부르는 함수 이름은 서버 함수 이름과 키·값이 같다 (서버 전용 RENEW·WEBHOOK 제외)', () => {
    const serverEntries = toEntries(BillingFunctionName);

    for (const entry of toEntries(ClientFunction)) {
      expect(serverEntries).toContainEqual(entry);
    }

    expect(Object.values(ClientFunction).sort()).toEqual(
      Object.values(BillingFunctionName)
        .filter((name) => name !== BillingFunctionName.RENEW && name !== BillingFunctionName.WEBHOOK)
        .sort(),
    );
  });

  it('구독 유예 상수가 같다 (ACTIVE 3시간, PAST_DUE 4일)', () => {
    expect(SERVER_ACTIVE_GRACE_MS).toBe(CLIENT_ACTIVE_GRACE_MS);
    expect(SERVER_PAST_DUE_GRACE_MS).toBe(CLIENT_PAST_DUE_GRACE_MS);
  });

  it('주기별 금액·주문명이 같다', () => {
    for (const interval of Object.values(ClientPlanInterval)) {
      const serverInterval = interval as string as ServerPlanInterval;

      expect(resolveServerPrice(serverInterval)).toBe(resolveClientPrice(interval));
      expect(resolveServerOrderName(serverInterval)).toBe(resolveClientOrderName(interval));
    }
  });

  it.each([
    '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10',
    'a'.repeat(21),
    'a'.repeat(22),
    'a'.repeat(50),
    'a'.repeat(51),
    'abc.def@ghi_jkl-mno=pqrs',
    'abcdefghijklmnopqrstu/',
    'abcdefghijklmnopqrstu ',
  ])('customerKey 규칙이 같다: %s', (key) => {
    expect(isValidServerCustomerKey(key)).toBe(isValidClientCustomerKey(key));
  });
});
