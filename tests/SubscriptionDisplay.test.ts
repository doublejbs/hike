import { describe, expect, it } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { FREE_ENTITLEMENT, PAST_DUE_GRACE_MS, resolveEntitlement } from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { PlanInterval } from '@shared/billing/PlanInterval';
import type { Subscription } from '@shared/billing/Subscription';
import { SubscriptionStatus } from '@shared/billing/SubscriptionStatus';
import { SubscriptionNotice } from '@renderer/model/SubscriptionNotice';
import {
  describeStartBetaHint,
  START_BETA_HINT_SIGNED_IN,
  START_BETA_HINT_SIGNED_OUT,
  AUTO_RENEWAL_NOTICE,
  PAID_FEATURE_DESCRIPTIONS,
  PAID_FEATURE_LABELS,
  describeBillingError,
  NEUTRAL_CARD_LABEL,
  describeCancelConfirmation,
  describeCardIssuer,
  describeCheckoutUnavailable,
  describePlanInterval,
  describeSubscriptionNotice,
  describeSubscriptionPeriod,
  describeSubscriptionStatus,
  formatBillingDate,
  readCardSuffix,
} from '@renderer/ui/billing/SubscriptionDisplay';

const PERIOD_END = '2026-02-28T15:00:00.000Z';

const createSubscription = (overrides: Partial<Subscription> = {}): Subscription => ({
  planInterval: PlanInterval.MONTH,
  status: SubscriptionStatus.ACTIVE,
  currentPeriodStart: '2026-01-31T15:00:00.000Z',
  currentPeriodEnd: PERIOD_END,
  nextChargeAt: PERIOD_END,
  cardIssuerCode: '61',
  cardNumberMasked: '43301234****123*',
  ...overrides,
});

const BEFORE_END = Date.parse(PERIOD_END) - 1;

describe('SubscriptionDisplay', () => {
  it('날짜는 KST 달력으로 보인다 (UTC 2/28 15시 = KST 3/1)', () => {
    expect(formatBillingDate(PERIOD_END)).toBe('2026년 3월 1일');
    expect(formatBillingDate('nope')).toBe('-');
  });

  it('상태·주기 이름', () => {
    expect(describeSubscriptionStatus(SubscriptionStatus.ACTIVE)).toBe('구독 중');
    expect(describeSubscriptionStatus(SubscriptionStatus.CANCELED)).toBe('해지 예약됨');
    expect(describeSubscriptionStatus(SubscriptionStatus.PAST_DUE)).toBe('결제 재시도 중');
    expect(describeSubscriptionStatus(SubscriptionStatus.EXPIRED)).toBe('구독 종료');
    expect(describePlanInterval(PlanInterval.MONTH)).toBe('월 구독');
    expect(describePlanInterval(PlanInterval.YEAR)).toBe('연 구독');
  });

  it('정상은 다음 결제일, 해지 예약은 종료일을 보인다', () => {
    const active = createSubscription();
    const canceled = createSubscription({ status: SubscriptionStatus.CANCELED, nextChargeAt: null });

    expect(describeSubscriptionPeriod(active, resolveEntitlement(active, BEFORE_END, false))).toBe('다음 결제일 2026년 3월 1일');
    expect(describeSubscriptionPeriod(canceled, resolveEntitlement(canceled, BEFORE_END, false))).toBe(
      '2026년 3월 1일에 구독이 끝납니다. 다음 결제는 하지 않습니다.',
    );
    expect(describeSubscriptionPeriod(canceled, FREE_ENTITLEMENT)).toBe('2026년 3월 1일에 구독이 끝났습니다.');
  });

  it('결제 재시도 중은 유예(4일)까지의 이용 가능 기한을 보인다', () => {
    const pastDue = createSubscription({ status: SubscriptionStatus.PAST_DUE });
    const text = describeSubscriptionPeriod(pastDue, resolveEntitlement(pastDue, BEFORE_END + PAST_DUE_GRACE_MS, false));

    expect(text).toContain('2026년 3월 5일까지');
    expect(describeSubscriptionPeriod(pastDue, FREE_ENTITLEMENT)).toContain('2026년 3월 5일까지');
  });

  it('카드 끝자리는 마스킹된 번호의 끝 4글자', () => {
    expect(readCardSuffix('43301234****123*')).toBe('123*');
    expect(readCardSuffix(null)).toBeNull();
    expect(readCardSuffix('')).toBeNull();
  });

  it('카드사는 포트원 카드사 값을 한글 이름으로, 모르거나 없으면 중립 표기 "카드"', () => {
    expect(describeCardIssuer('SHINHAN_CARD')).toBe('신한카드');
    expect(describeCardIssuer('TOSS_BANK')).toBe('토스뱅크');
    expect(NEUTRAL_CARD_LABEL).toBe('카드');
    // 이전 결제사의 숫자 카드사 코드·알 수 없는 값·프로토타입 키는 중립 표기
    for (const code of ['61', 'UNKNOWN_CARD', 'toString', '__proto__', '', null]) {
      expect(describeCardIssuer(code)).toBe(NEUTRAL_CARD_LABEL);
    }
  });

  it('자동 결제 고지·안내·오류 문구는 한글이고, 사용자 취소는 문구가 없다', () => {
    expect(AUTO_RENEWAL_NOTICE).toContain('매 주기 자동으로 결제됩니다');

    for (const notice of Object.values(SubscriptionNotice)) {
      expect(describeSubscriptionNotice(notice)).toMatch(/[가-힣]/);
    }

    for (const feature of Object.values(PaidFeature)) {
      expect(PAID_FEATURE_LABELS[feature]).toMatch(/[가-힣]/);
      expect(PAID_FEATURE_DESCRIPTIONS[feature]).toMatch(/[가-힣]/);
    }

    expect(describeSubscriptionNotice(SubscriptionNotice.PLAN_LIMIT)).toContain('3개');
    expect(PAID_FEATURE_LABELS[PaidFeature.EXTENDED_PLAN_LIMIT]).toBe('계획 200개 저장');
    expect(AUTO_RENEWAL_NOTICE.match(/주기/g)).toHaveLength(1);
    expect(describeBillingError(BillingErrorCode.USER_CANCELED)).toBeNull();
    expect(describeBillingError(null)).toBeNull();
    expect(describeBillingError(BillingErrorCode.NETWORK)).toMatch(/네트워크/);
  });

  it('해지 확인 문구: PAST_DUE는 바로 끝난다는 안내, ACTIVE는 해지 예약', () => {
    expect(describeCancelConfirmation(SubscriptionStatus.PAST_DUE)).toMatchObject({ confirmLabel: '지금 해지' });
    expect(describeCancelConfirmation(SubscriptionStatus.PAST_DUE).message).toContain('바로 구독이 끝나고 Plus 기능이 잠깁니다');
    expect(describeCancelConfirmation(SubscriptionStatus.ACTIVE)).toMatchObject({ confirmLabel: '해지 예약' });
    expect(describeSubscriptionNotice(SubscriptionNotice.ENDED)).toContain('바로 끝나');
  });

  it('결제를 시작할 수 없을 때의 안내: 웹은 "결제가 아직 준비되지 않았습니다", 데스크탑은 웹 버전 안내', () => {
    expect(
      describeCheckoutUnavailable({ mode: BillingCheckoutMode.IN_APP, isReady: false, subscribePageUrl: null }),
    ).toBe('결제가 아직 준비되지 않았습니다.');
    expect(
      describeCheckoutUnavailable({ mode: BillingCheckoutMode.EXTERNAL_SITE, isReady: false, subscribePageUrl: null }),
    ).toContain('웹 버전');
    expect(
      describeCheckoutUnavailable({ mode: BillingCheckoutMode.IN_APP, isReady: true, subscribePageUrl: null }),
    ).toBeNull();
  });
});

describe('describeStartBetaHint', () => {
  it('비로그인은 홍보 여부를 따른다', () => {
    expect(describeStartBetaHint(true, false, true)).toBe(START_BETA_HINT_SIGNED_OUT);
    expect(describeStartBetaHint(true, true, false)).toBeNull();
  });

  it('로그인 계정은 실제 베타 개방 여부를 따른다', () => {
    expect(describeStartBetaHint(false, true, false)).toBe(START_BETA_HINT_SIGNED_IN);
    expect(describeStartBetaHint(false, false, true)).toBeNull();
  });
});
