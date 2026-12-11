import { describe, expect, it } from 'vitest';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { normalizeBillingErrorCode, toBillingErrorMessage } from '@shared/billing/BillingErrorMessage';
import {
  MONTHLY_PRICE,
  YEARLY_PRICE,
  formatWon,
  resolveOrderName,
  resolvePrice,
} from '@shared/billing/BillingPricing';
import { isValidCustomerKey } from '@shared/billing/CustomerKeyRule';
import {
  ACTIVE_RENEWAL_GRACE_MS,
  FREE_ENTITLEMENT,
  FREE_PLAN_LIMIT,
  PAST_DUE_GRACE_MS,
  SUBSCRIBER_PLAN_LIMIT,
  canCancelSubscription,
  canResumeSubscription,
  canStartSubscription,
  canUseFeature,
  resolveEntitlement,
} from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { isPlanInterval } from '@shared/billing/PlanIntervalGuard';
import type { Subscription } from '@shared/billing/Subscription';
import { parseSubscriptionRow } from '@shared/billing/Subscription';
import { SubscriptionStatus } from '@shared/billing/SubscriptionStatus';
import {
  resolvePortOneClientConfig,
  validatePortOneChannelKey,
  validatePortOneStoreId,
} from '@shared/billing/PortOneClientConfig';
import { PortOneClientValueStatus } from '@shared/billing/PortOneClientValueStatus';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const PERIOD_START = '2026-01-01T00:00:00.000Z';
const PERIOD_END = '2026-02-01T00:00:00.000Z';
const END_MS = Date.parse(PERIOD_END);

const createSubscription = (overrides: Partial<Subscription> = {}): Subscription => ({
  planInterval: PlanInterval.MONTH,
  status: SubscriptionStatus.ACTIVE,
  currentPeriodStart: PERIOD_START,
  currentPeriodEnd: PERIOD_END,
  nextChargeAt: PERIOD_END,
  cardIssuerCode: '61',
  cardNumberMasked: '43301234****123*',
  ...overrides,
});

describe('BillingPricing', () => {
  it('월 4,900원·연 49,000원과 주문명을 돌려준다', () => {
    expect(MONTHLY_PRICE).toBe(4900);
    expect(YEARLY_PRICE).toBe(49000);
    expect(resolvePrice(PlanInterval.MONTH)).toBe(4900);
    expect(resolvePrice(PlanInterval.YEAR)).toBe(49000);
    expect(resolveOrderName(PlanInterval.MONTH)).toBe('Trail Studio Plus 월 구독');
    expect(resolveOrderName(PlanInterval.YEAR)).toBe('Trail Studio Plus 연 구독');
  });

  it('원화를 세 자리 쉼표로 표시한다', () => {
    expect(formatWon(4900)).toBe('4,900원');
    expect(formatWon(49000)).toBe('49,000원');
    expect(formatWon(0)).toBe('0원');
    expect(formatWon(999)).toBe('999원');
    expect(formatWon(1234567)).toBe('1,234,567원');
    expect(formatWon(-4900)).toBe('-4,900원');
  });
});

describe('resolveEntitlement', () => {
  it('구독이 없으면 무료다', () => {
    expect(resolveEntitlement(null, END_MS - 1, false)).toEqual(FREE_ENTITLEMENT);
    expect(FREE_ENTITLEMENT).toEqual({
      isSubscriber: false,
      planLimit: FREE_PLAN_LIMIT,
      accessUntilMs: null,
      isBetaOpen: false,
    });
    expect(FREE_PLAN_LIMIT).toBe(3);
    expect(SUBSCRIBER_PLAN_LIMIT).toBe(200);
    expect(ACTIVE_RENEWAL_GRACE_MS).toBe(3 * HOUR_MS);
    expect(PAST_DUE_GRACE_MS).toBe(4 * DAY_MS);
  });

  it('ACTIVE는 기간 끝 + 3시간(갱신 청구 여유)까지 구독자', () => {
    const subscription = createSubscription();
    const graceEnd = END_MS + ACTIVE_RENEWAL_GRACE_MS;

    expect(resolveEntitlement(subscription, graceEnd - 1, false)).toEqual({
      isSubscriber: true,
      planLimit: SUBSCRIBER_PLAN_LIMIT,
      accessUntilMs: graceEnd,
      isBetaOpen: false,
    });
    expect(resolveEntitlement(subscription, graceEnd, false).isSubscriber).toBe(false);
    expect(resolveEntitlement(subscription, graceEnd, false).planLimit).toBe(FREE_PLAN_LIMIT);
  });

  it('CANCELED는 유예 없이 기간 끝 직전까지만 구독자', () => {
    const subscription = createSubscription({ status: SubscriptionStatus.CANCELED, nextChargeAt: null });

    expect(resolveEntitlement(subscription, END_MS - 1, false)).toEqual({
      isSubscriber: true,
      planLimit: SUBSCRIBER_PLAN_LIMIT,
      accessUntilMs: END_MS,
      isBetaOpen: false,
    });
    expect(resolveEntitlement(subscription, END_MS, false).isSubscriber).toBe(false);
  });

  it('PAST_DUE는 기간 끝 + 4일 유예까지 구독자', () => {
    const subscription = createSubscription({ status: SubscriptionStatus.PAST_DUE });
    const graceEnd = END_MS + PAST_DUE_GRACE_MS;

    expect(resolveEntitlement(subscription, graceEnd - 1, false)).toEqual({
      isSubscriber: true,
      planLimit: SUBSCRIBER_PLAN_LIMIT,
      accessUntilMs: graceEnd,
      isBetaOpen: false,
    });
    expect(resolveEntitlement(subscription, graceEnd, false).isSubscriber).toBe(false);
  });

  it('EXPIRED는 기간이 남아도 무료', () => {
    const subscription = createSubscription({ status: SubscriptionStatus.EXPIRED });

    expect(resolveEntitlement(subscription, END_MS - DAY_MS, false).isSubscriber).toBe(false);
  });

  it('기간 끝 시각을 해석할 수 없으면 무료', () => {
    const subscription = createSubscription({ currentPeriodEnd: 'not a date' });

    expect(resolveEntitlement(subscription, 0, false).isSubscriber).toBe(false);
  });

  it('canUseFeature는 구독자에게만 유료 기능을 연다', () => {
    const subscriber = resolveEntitlement(createSubscription(), END_MS - 1, false);
    const free = resolveEntitlement(null, END_MS - 1, false);

    for (const feature of Object.values(PaidFeature)) {
      expect(canUseFeature(subscriber, feature)).toBe(true);
      expect(canUseFeature(free, feature)).toBe(false);
    }

    expect(PaidFeature.EXTENDED_PLAN_LIMIT).toBe('EXTENDED_PLAN_LIMIT');
  });
});

describe('resolveEntitlement — 베타 전체 개방 (F14-B)', () => {
  it('구독 없음 + 베타 개방: 한도 200·모든 유료 기능, 구독자 판정·혜택 끝은 실제 구독 기준', () => {
    const entitlement = resolveEntitlement(null, END_MS - 1, true);

    expect(entitlement).toEqual({
      isSubscriber: false,
      planLimit: SUBSCRIBER_PLAN_LIMIT,
      accessUntilMs: null,
      isBetaOpen: true,
    });

    for (const feature of Object.values(PaidFeature)) {
      expect(canUseFeature(entitlement, feature)).toBe(true);
    }
  });

  it('만료된 구독 + 베타 개방: 구독자는 아니지만 기능은 열린다', () => {
    const expired = createSubscription({ status: SubscriptionStatus.EXPIRED });
    const pastEnd = createSubscription();
    const afterGrace = END_MS + ACTIVE_RENEWAL_GRACE_MS;

    for (const entitlement of [
      resolveEntitlement(expired, END_MS - DAY_MS, true),
      resolveEntitlement(pastEnd, afterGrace, true),
    ]) {
      expect(entitlement).toEqual({
        isSubscriber: false,
        planLimit: SUBSCRIBER_PLAN_LIMIT,
        accessUntilMs: null,
        isBetaOpen: true,
      });
      expect(canUseFeature(entitlement, PaidFeature.FLYTHROUGH)).toBe(true);
    }
  });

  it('기간 끝을 해석할 수 없는 구독 + 베타 개방도 베타로 연다', () => {
    const entitlement = resolveEntitlement(createSubscription({ currentPeriodEnd: 'not a date' }), 0, true);

    expect(entitlement.isBetaOpen).toBe(true);
    expect(entitlement.planLimit).toBe(SUBSCRIBER_PLAN_LIMIT);
    expect(canUseFeature(entitlement, PaidFeature.EXPORT)).toBe(true);
  });

  it('구독자 + 베타 개방: 구독자 판정·혜택 끝은 그대로', () => {
    expect(resolveEntitlement(createSubscription(), END_MS - 1, true)).toEqual({
      isSubscriber: true,
      planLimit: SUBSCRIBER_PLAN_LIMIT,
      accessUntilMs: END_MS + ACTIVE_RENEWAL_GRACE_MS,
      isBetaOpen: true,
    });
  });

  it('구독자 + 베타 닫힘: 구독자로 연다', () => {
    const entitlement = resolveEntitlement(createSubscription(), END_MS - 1, false);

    expect(entitlement.isBetaOpen).toBe(false);
    expect(canUseFeature(entitlement, PaidFeature.WEATHER)).toBe(true);
  });

  it('구독 없음 + 베타 닫힘: 무료(잠금)', () => {
    const entitlement = resolveEntitlement(null, END_MS - 1, false);

    expect(entitlement).toEqual(FREE_ENTITLEMENT);
    expect(canUseFeature(entitlement, PaidFeature.WEATHER)).toBe(false);
  });
});

describe('구독 행 상태 규칙 (새 구독·해지·재개)', () => {
  it('새 구독은 구독 없음·EXPIRED·기간이 끝난 CANCELED만 허용한다', () => {
    expect(canStartSubscription(null, END_MS)).toBe(true);
    expect(canStartSubscription(createSubscription({ status: SubscriptionStatus.EXPIRED }), END_MS - DAY_MS)).toBe(
      true,
    );

    const canceled = createSubscription({ status: SubscriptionStatus.CANCELED, nextChargeAt: null });

    expect(canStartSubscription(canceled, END_MS - 1)).toBe(false);
    expect(canStartSubscription(canceled, END_MS)).toBe(true);
  });

  it('ACTIVE·PAST_DUE는 유예가 지나도(청구 대상인 동안) 새 구독을 허용하지 않는다', () => {
    for (const status of [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE]) {
      const subscription = createSubscription({ status });

      expect(canStartSubscription(subscription, END_MS - 1)).toBe(false);
      expect(canStartSubscription(subscription, END_MS + 30 * DAY_MS)).toBe(false);
    }
  });

  it('해지는 ACTIVE·PAST_DUE면 기간·유예와 관계없이, 재개는 기간이 남은 CANCELED만', () => {
    expect(canCancelSubscription(createSubscription())).toBe(true);
    expect(canCancelSubscription(createSubscription({ status: SubscriptionStatus.PAST_DUE }))).toBe(true);
    expect(canCancelSubscription(createSubscription({ status: SubscriptionStatus.CANCELED }))).toBe(false);
    expect(canCancelSubscription(null)).toBe(false);

    const canceled = createSubscription({ status: SubscriptionStatus.CANCELED, nextChargeAt: null });

    expect(canResumeSubscription(canceled, END_MS - 1)).toBe(true);
    expect(canResumeSubscription(canceled, END_MS)).toBe(false);
    expect(canResumeSubscription(createSubscription(), END_MS - 1)).toBe(false);
    expect(canResumeSubscription(null, END_MS - 1)).toBe(false);
  });
});

describe('isPlanInterval', () => {
  it('MONTH·YEAR 문자열만 통과한다', () => {
    expect(isPlanInterval('MONTH')).toBe(true);
    expect(isPlanInterval('YEAR')).toBe(true);

    for (const value of ['month', 'WEEK', '', null, undefined, 1, {}]) {
      expect(isPlanInterval(value)).toBe(false);
    }
  });
});

describe('parseSubscriptionRow', () => {
  const row = {
    user_id: '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10',
    plan_interval: 'YEAR',
    status: 'PAST_DUE',
    anchor_at: '2026-01-01T00:00:00+00:00',
    cycle_index: 0,
    current_period_start: '2026-01-01T00:00:00+00:00',
    current_period_end: '2027-01-01T00:00:00+00:00',
    next_charge_at: '2027-01-02T00:00:00+00:00',
    retry_count: 1,
    card_issuer_code: '61',
    card_number_masked: '43301234****123*',
    updated_at: '2027-01-01T00:00:00+00:00',
  };

  it('DB 행을 Subscription으로 바꾸고 시각은 ISO로 정규화한다', () => {
    expect(parseSubscriptionRow(row)).toEqual({
      planInterval: PlanInterval.YEAR,
      status: SubscriptionStatus.PAST_DUE,
      currentPeriodStart: '2026-01-01T00:00:00.000Z',
      currentPeriodEnd: '2027-01-01T00:00:00.000Z',
      nextChargeAt: '2027-01-02T00:00:00.000Z',
      cardIssuerCode: '61',
      cardNumberMasked: '43301234****123*',
    });
  });

  it('null 가능 열이 null이거나 잘못되면 null로 둔다', () => {
    const parsed = parseSubscriptionRow({
      ...row,
      next_charge_at: null,
      card_issuer_code: null,
      card_number_masked: 12,
    });

    expect(parsed?.nextChargeAt).toBeNull();
    expect(parsed?.cardIssuerCode).toBeNull();
    expect(parsed?.cardNumberMasked).toBeNull();
  });

  it.each([
    null,
    'row',
    [],
    { ...row, plan_interval: 'WEEK' },
    { ...row, status: 'active' },
    { ...row, current_period_start: 'yesterday' },
    { ...row, current_period_end: null },
    { ...row, current_period_end: 1767225600000 },
    { ...row, current_period_end: '2025-12-31T00:00:00+00:00' },
    { ...row, next_charge_at: 'soon' },
  ])('필수 값이 잘못된 행은 null: %#', (value) => {
    expect(parseSubscriptionRow(value)).toBeNull();
  });
});

describe('isValidCustomerKey', () => {
  it.each([
    '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10',
    'a'.repeat(22),
    'A'.repeat(50),
    'user.name@example_com-key=1',
  ])('허용: %s', (key) => {
    expect(isValidCustomerKey(key)).toBe(true);
  });

  it.each([
    'a'.repeat(21),
    'a'.repeat(51),
    '',
    'abcdefghijklmnopqrstuv w',
    'abcdefghijklmnopqrstu/',
    'abcdefghijklmnopqrstu가',
    'abcdefghijklmnopqrstu\n',
  ])('거부: %j', (key) => {
    expect(isValidCustomerKey(key)).toBe(false);
  });

  it('문자열이 아니면 거부한다', () => {
    expect(isValidCustomerKey(undefined as unknown as string)).toBe(false);
  });
});

const STORE_ID = 'store-11111111-2222-3333-4444-555555555555';
const CHANNEL_KEY = 'channel-key-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

describe('포트원 클라이언트 값 검증', () => {
  it.each([STORE_ID, ` ${STORE_ID.toUpperCase().replace('STORE-', 'store-')}\n`])('Store ID 허용: %j', (value) => {
    expect(validatePortOneStoreId(value)).toBe(PortOneClientValueStatus.OK);
  });

  it.each([CHANNEL_KEY, ` ${CHANNEL_KEY} `])('채널 키 허용: %j', (value) => {
    expect(validatePortOneChannelKey(value)).toBe(PortOneClientValueStatus.OK);
  });

  it.each([undefined, null, '', '   '])('비면 MISSING: %j', (value) => {
    expect(validatePortOneStoreId(value)).toBe(PortOneClientValueStatus.MISSING);
    expect(validatePortOneChannelKey(value)).toBe(PortOneClientValueStatus.MISSING);
  });

  it.each([
    // API Secret·웹훅 시크릿을 잘못 넣은 경우
    'fake-portone-v2-api-secret-0123456789abcdef',
    'whsec_ZmFrZS13ZWJob29r',
    'store-11111111-2222-3333-4444-55555555555',
    'store-11111111222233334444555555555555',
    `${STORE_ID},${STORE_ID}`,
    `"${STORE_ID}"`,
    CHANNEL_KEY,
  ])('Store ID 형식이 다르면 INVALID: %s', (value) => {
    expect(validatePortOneStoreId(value)).toBe(PortOneClientValueStatus.INVALID);
  });

  it.each(['fake-portone-v2-api-secret', STORE_ID, 'channel-key-xyz', `channel-${CHANNEL_KEY}`])(
    '채널 키 형식이 다르면 INVALID: %s',
    (value) => {
      expect(validatePortOneChannelKey(value)).toBe(PortOneClientValueStatus.INVALID);
    },
  );

  it('두 값이 모두 맞을 때만 앞뒤 공백을 뗀 설정을 돌려준다', () => {
    expect(resolvePortOneClientConfig(` ${STORE_ID} `, `${CHANNEL_KEY}\n`)).toEqual({ storeId: STORE_ID, channelKey: CHANNEL_KEY });
    expect(resolvePortOneClientConfig(STORE_ID, undefined)).toBeNull();
    expect(resolvePortOneClientConfig(undefined, CHANNEL_KEY)).toBeNull();
    expect(resolvePortOneClientConfig(STORE_ID, 'bad')).toBeNull();
  });

  it('결과에 값을 담지 않는다', () => {
    expect(JSON.stringify(validatePortOneStoreId('fake-secret-ABCDEFGH'))).not.toContain('ABCDEFGH');
  });
});

describe('BillingErrorMessage', () => {
  it('모든 코드에 존댓말 문구가 있고 사용자 취소만 null이다', () => {
    for (const code of Object.values(BillingErrorCode)) {
      const message = toBillingErrorMessage(code);

      if (code === BillingErrorCode.USER_CANCELED) {
        expect(message).toBeNull();
      } else {
        expect(message).toMatch(/(니다|세요)\.$/);
      }
    }
  });

  it('필수 코드를 모두 갖는다', () => {
    expect(Object.values(BillingErrorCode)).toEqual(
      expect.arrayContaining([
        'ALREADY_SUBSCRIBED',
        'NOT_SUBSCRIBED',
        'INVALID_REQUEST',
        'INVALID_CALLBACK',
        'CUSTOMER_KEY_MISMATCH',
        'CARD_REJECTED',
        'PAYMENT_FAILED',
        'USER_CANCELED',
        'NOT_CONFIGURED',
        'UNAUTHORIZED',
        'NETWORK',
        'UNKNOWN',
      ]),
    );
  });

  it('알 수 없는 값은 UNKNOWN으로 정규화한다', () => {
    expect(normalizeBillingErrorCode('CARD_REJECTED')).toBe(BillingErrorCode.CARD_REJECTED);
    expect(normalizeBillingErrorCode('card_rejected')).toBe(BillingErrorCode.UNKNOWN);
    expect(normalizeBillingErrorCode('REJECT_CARD_COMPANY')).toBe(BillingErrorCode.UNKNOWN);
    expect(normalizeBillingErrorCode('toString')).toBe(BillingErrorCode.UNKNOWN);
    expect(normalizeBillingErrorCode(undefined)).toBe(BillingErrorCode.UNKNOWN);
    expect(normalizeBillingErrorCode(42)).toBe(BillingErrorCode.UNKNOWN);
    expect(normalizeBillingErrorCode({ code: 'NETWORK' })).toBe(BillingErrorCode.UNKNOWN);
  });
});
