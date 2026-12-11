/** 구독 화면·잠금 안내의 표시 문구 (훅·뷰와 떼어 node 환경에서 테스트한다) */
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import type { BillingCheckout } from '@shared/billing/BillingCheckout';
import { toBillingErrorMessage } from '@shared/billing/BillingErrorMessage';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import type { Entitlement } from '@shared/billing/Entitlement';
import { PAST_DUE_GRACE_MS } from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { PortOneCardIssuer } from '@shared/billing/PortOneCardIssuer';
import type { Subscription } from '@shared/billing/Subscription';
import { SubscriptionStatus } from '@shared/billing/SubscriptionStatus';
import { SubscriptionNotice } from '@renderer/model/SubscriptionNotice';
import {
  EXTENDED_PLAN_LIMIT_DESCRIPTION,
  EXTENDED_PLAN_LIMIT_LABEL,
  FREE_PLAN_LIMIT_MESSAGE,
} from '@renderer/service/PlanLimitMessage';

/** 구독 기간은 KST 달력 기준이므로 날짜도 KST로 보인다 */
const BILLING_TIME_ZONE = 'Asia/Seoul';
const CARD_SUFFIX_LENGTH = 4;

/** 카드사를 모를 때의 중립 문구 */
export const NEUTRAL_CARD_LABEL = '카드';

/** 포트원 카드사 값 → 한글 이름 (스키마 enum의 제목) */
const CARD_ISSUER_LABELS: Record<PortOneCardIssuer, string> = {
  [PortOneCardIssuer.KOREA_DEVELOPMENT_BANK]: 'KDB산업은행',
  [PortOneCardIssuer.KFCC]: '새마을금고',
  [PortOneCardIssuer.SHINHYUP]: '신협',
  [PortOneCardIssuer.EPOST]: '우체국',
  [PortOneCardIssuer.SAVINGS_BANK_KOREA]: '저축은행',
  [PortOneCardIssuer.KAKAO_BANK]: '카카오뱅크',
  [PortOneCardIssuer.WOORI_CARD]: '우리카드',
  [PortOneCardIssuer.BC_CARD]: 'BC카드',
  [PortOneCardIssuer.GWANGJU_CARD]: '광주카드',
  [PortOneCardIssuer.SAMSUNG_CARD]: '삼성카드',
  [PortOneCardIssuer.SHINHAN_CARD]: '신한카드',
  [PortOneCardIssuer.HYUNDAI_CARD]: '현대카드',
  [PortOneCardIssuer.LOTTE_CARD]: '롯데카드',
  [PortOneCardIssuer.SUHYUP_CARD]: '수협카드',
  [PortOneCardIssuer.CITI_CARD]: '씨티카드',
  [PortOneCardIssuer.NH_CARD]: 'NH카드',
  [PortOneCardIssuer.JEONBUK_CARD]: '전북카드',
  [PortOneCardIssuer.JEJU_CARD]: '제주카드',
  [PortOneCardIssuer.HANA_CARD]: '하나카드',
  [PortOneCardIssuer.KOOKMIN_CARD]: '국민카드',
  [PortOneCardIssuer.K_BANK]: '케이뱅크',
  [PortOneCardIssuer.TOSS_BANK]: '토스뱅크',
  [PortOneCardIssuer.MIRAE_ASSET_SECURITIES]: '미래에셋증권',
};
const KNOWN_CARD_ISSUERS = new Set<string>(Object.values(PortOneCardIssuer));

const isKnownCardIssuer = (value: string): value is PortOneCardIssuer => KNOWN_CARD_ISSUERS.has(value);

const UNKNOWN_DATE = '-';

const DATE_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: BILLING_TIME_ZONE,
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  [SubscriptionStatus.ACTIVE]: '구독 중',
  [SubscriptionStatus.CANCELED]: '해지 예약됨',
  [SubscriptionStatus.PAST_DUE]: '결제 재시도 중',
  [SubscriptionStatus.EXPIRED]: '구독 종료',
};

const INTERVAL_LABELS: Record<PlanInterval, string> = {
  [PlanInterval.MONTH]: '월 구독',
  [PlanInterval.YEAR]: '연 구독',
};

const NOTICE_MESSAGES: Record<SubscriptionNotice, string> = {
  [SubscriptionNotice.CONFIRMED]: 'Trail Studio Plus 구독을 시작했습니다. 이제 Plus 기능을 모두 쓸 수 있습니다.',
  [SubscriptionNotice.CANCELED]:
    '해지를 예약했습니다. 이용 기간이 끝날 때까지 Plus 기능을 쓸 수 있고, 다음 결제는 하지 않습니다.',
  [SubscriptionNotice.ENDED]: '구독을 해지했습니다. 구독이 바로 끝나 Plus 기능이 잠겼고, 남은 결제 재시도도 하지 않습니다.',
  [SubscriptionNotice.RESUMED]: '구독을 다시 이어 갑니다. 다음 결제일에 자동으로 결제됩니다.',
  [SubscriptionNotice.EXTERNAL_OPENED]:
    '브라우저에서 웹 구독 화면을 열었습니다. 같은 계정으로 로그인해 구독·해지·재개를 마친 뒤 이 창으로 돌아오면 구독 상태를 새로 고칩니다.',
  [SubscriptionNotice.PLAN_LIMIT]: FREE_PLAN_LIMIT_MESSAGE,
};

/** 잠긴 기능 이름 */
export const PAID_FEATURE_LABELS: Record<PaidFeature, string> = {
  [PaidFeature.EXTENDED_PLAN_LIMIT]: EXTENDED_PLAN_LIMIT_LABEL,
  [PaidFeature.FLYTHROUGH]: '가상 등산',
  [PaidFeature.EXPORT]: 'GPX 내보내기',
  [PaidFeature.WEATHER]: '기상·일조 분석',
  [PaidFeature.TIMETABLE]: '산행 시간표',
  [PaidFeature.ESCAPE_ROUTE]: '탈출로 분석',
  [PaidFeature.SLOPE_ANALYSIS]: '경사·난이도 분석',
  [PaidFeature.MULTI_DAY]: '다일 산행 계획',
  [PaidFeature.PLAN_SHARE]: '계획 공유',
  [PaidFeature.OFFLINE_PACK]: '오프라인 지도',
};

/** 잠긴 기능 자리의 설명 */
export const PAID_FEATURE_DESCRIPTIONS: Record<PaidFeature, string> = {
  [PaidFeature.EXTENDED_PLAN_LIMIT]: EXTENDED_PLAN_LIMIT_DESCRIPTION,
  [PaidFeature.FLYTHROUGH]: '가상 등산(플라이스루)은 Trail Studio Plus 구독자만 쓸 수 있습니다.',
  [PaidFeature.EXPORT]: 'GPX 내보내기는 Trail Studio Plus 구독자만 쓸 수 있습니다. GPX 가져오기는 무료입니다.',
  [PaidFeature.WEATHER]: '48시간 기상 예보와 일출·일몰 여유 분석은 Trail Studio Plus 구독자만 볼 수 있습니다.',
  [PaidFeature.TIMETABLE]:
    '페이스·짐·휴식을 반영한 구간별 도착·출발 시각과 늦어도 출발할 시각은 Trail Studio Plus 구독자만 볼 수 있습니다.',
  [PaidFeature.ESCAPE_ROUTE]:
    '경로 위 지점마다 가장 가까운 하산 지점과 거리·시간을 알려 주는 탈출로 분석은 Trail Studio Plus 구독자만 볼 수 있습니다.',
  [PaidFeature.SLOPE_ANALYSIS]:
    '경사 구간별 거리 분포, 급경사 구간 지도 표시, 난이도 근거, 저장한 계획과의 비교는 Trail Studio Plus 구독자만 볼 수 있습니다.',
  [PaidFeature.MULTI_DAY]:
    '중간 경유점에서 숙박하고 다음 날 이어 가는 다일 산행·종주 일정(일차별 시간표·일몰 확인)은 Trail Studio Plus 구독자만 쓸 수 있습니다.',
  [PaidFeature.PLAN_SHARE]:
    '저장한 계획의 보기 링크·수정 링크 만들기는 Trail Studio Plus 구독자만 쓸 수 있습니다. 받은 링크로 보기·수정하기는 무료입니다.',
  [PaidFeature.OFFLINE_PACK]:
    '계획 경로 주변 지도와 계획을 기기에 저장해 통신 없이 쓰는 오프라인 지도는 Trail Studio Plus 구독자만 쓸 수 있습니다.',
};

/** 자동 결제 고지 (구독 버튼 가까이에 둔다) */
export const AUTO_RENEWAL_NOTICE =
  '구독하면 등록한 카드로 매 주기 자동으로 결제됩니다. 언제든 해지할 수 있고, 해지하면 남은 기간까지 쓰고 다음 결제는 하지 않습니다.';

/** 베타 기간 전체 개방 안내 (F14-B — 구독 대화상자·모바일 설정 구독 항목) */
export const BETA_OPEN_NOTICE = '베타 기간에는 모든 Plus 기능을 무료로 쓸 수 있습니다';

/** 잠긴 유료 기능의 비로그인 안내 */
export const SIGNED_OUT_NOTE = '로그인하면 Plus 구독 상태를 확인하고 이용할 수 있습니다.';
/** 잠긴 유료 기능의 비로그인 안내 (베타 홍보 중) */
export const SIGNED_OUT_BETA_NOTE = '베타 기간에는 로그인만 하면 무료로 쓸 수 있습니다.';

/** 지도 첫 화면 베타 안내: 로그인 계정 (베타 개방 중) */
export const START_BETA_HINT_SIGNED_IN = '베타 기간에는 Plus 기능을 모두 무료로 쓸 수 있습니다.';
/** 지도 첫 화면 베타 안내: 비로그인 (베타 홍보 중) */
export const START_BETA_HINT_SIGNED_OUT = '베타 기간에는 로그인만 하면 Plus 기능을 모두 무료로 쓸 수 있습니다.';

/**
 * 지도 첫 화면의 베타 안내. 로그인 계정은 실제 개방 여부(isBetaOpen), 비로그인은 홍보 여부(isBetaPromoted)를 따른다.
 * 둘 다 아니면 null
 */
export const describeStartBetaHint = (
  isSignedOut: boolean,
  isBetaOpen: boolean,
  isBetaPromoted: boolean,
): string | null => {
  if (isSignedOut) {
    return isBetaPromoted ? START_BETA_HINT_SIGNED_OUT : null;
  }

  return isBetaOpen ? START_BETA_HINT_SIGNED_IN : null;
};

/** 베타가 열려 있을 때만 안내 문구, 아니면 null */
export const describeBetaNotice = (isBetaOpen: boolean): string | null => (isBetaOpen ? BETA_OPEN_NOTICE : null);

/** 외부 링크(웹 구독 화면·약관·처리방침)를 열지 못했을 때 */
export const LINK_ERROR_MESSAGE = '브라우저에서 페이지를 열지 못했습니다. 잠시 후 다시 시도해 주세요.';

/** 데스크탑 "웹에서 관리" 안내 */
export const WEB_MANAGE_NOTICE =
  '이 앱에서는 구독 상태만 확인할 수 있습니다. 구독·해지·재개는 Trail Studio 웹 버전에서 같은 계정으로 로그인해 진행해 주세요.';

/** 해지 확인 단계의 문구와 확인 버튼 이름 */
interface CancelConfirmation {
  message: string;
  confirmLabel: string;
}

const ACTIVE_CANCEL_CONFIRMATION: CancelConfirmation = {
  message: '해지를 예약할까요? 남은 기간까지 Plus를 쓰고, 다음 결제는 하지 않습니다.',
  confirmLabel: '해지 예약',
};

/** 결제 재시도 중(PAST_DUE) 해지는 서버가 바로 끝낸다 */
const PAST_DUE_CANCEL_CONFIRMATION: CancelConfirmation = {
  message: '지금 해지하면 바로 구독이 끝나고 Plus 기능이 잠깁니다. 남은 결제 재시도도 하지 않습니다. 해지할까요?',
  confirmLabel: '지금 해지',
};

/** ISO 시각을 KST 날짜로 (예: 2026년 1월 31일). 해석할 수 없으면 '-' */
export const formatBillingDate = (iso: string): string => {
  const ms = Date.parse(iso);

  return Number.isFinite(ms) ? DATE_FORMAT.format(new Date(ms)) : UNKNOWN_DATE;
};

export const describeSubscriptionStatus = (status: SubscriptionStatus): string => STATUS_LABELS[status];

export const describePlanInterval = (interval: PlanInterval): string => INTERVAL_LABELS[interval];

/**
 * 상태별 기간 안내: 다음 결제일(정상) · 종료일(해지 예약·종료) · 이용 가능 기한(결제 재시도 중, 기간 끝 + 4일 유예).
 */
export const describeSubscriptionPeriod = (subscription: Subscription, entitlement: Entitlement): string => {
  const periodEnd = formatBillingDate(subscription.currentPeriodEnd);

  switch (subscription.status) {
    case SubscriptionStatus.ACTIVE:
      return subscription.nextChargeAt !== null && entitlement.isSubscriber
        ? `다음 결제일 ${formatBillingDate(subscription.nextChargeAt)}`
        : `이용 기간 ${periodEnd}까지`;
    case SubscriptionStatus.CANCELED:
      return entitlement.isSubscriber
        ? `${periodEnd}에 구독이 끝납니다. 다음 결제는 하지 않습니다.`
        : `${periodEnd}에 구독이 끝났습니다.`;
    case SubscriptionStatus.PAST_DUE: {
      const accessUntil =
        entitlement.accessUntilMs ?? Date.parse(subscription.currentPeriodEnd) + PAST_DUE_GRACE_MS;

      return `갱신 결제에 실패해 다시 시도하고 있습니다. ${formatBillingDate(new Date(accessUntil).toISOString())}까지 이용할 수 있습니다.`;
    }
    case SubscriptionStatus.EXPIRED:
    default:
      return `${periodEnd}에 구독이 끝났습니다.`;
  }
};

/** 해지 확인 문구: PAST_DUE는 즉시 종료, 그 밖은 해지 예약 */
export const describeCancelConfirmation = (status: SubscriptionStatus | null): CancelConfirmation =>
  status === SubscriptionStatus.PAST_DUE ? PAST_DUE_CANCEL_CONFIRMATION : ACTIVE_CANCEL_CONFIRMATION;

/** 마스킹된 카드 번호의 끝 4자리 (마스킹 문자 포함 그대로). 없으면 null */
export const readCardSuffix = (cardNumberMasked: string | null): string | null =>
  cardNumberMasked !== null && cardNumberMasked.length > 0 ? cardNumberMasked.slice(-CARD_SUFFIX_LENGTH) : null;

/** 카드사 이름 (포트원 card.issuer 값). 없거나 표에 없는 값은 중립 문구 '카드' */
export const describeCardIssuer = (cardIssuerCode: string | null): string =>
  cardIssuerCode !== null && isKnownCardIssuer(cardIssuerCode) ? CARD_ISSUER_LABELS[cardIssuerCode] : NEUTRAL_CARD_LABEL;

export const describeSubscriptionNotice = (notice: SubscriptionNotice): string => NOTICE_MESSAGES[notice];

/** 작업 오류 문구. 사용자 취소·오류 없음은 null */
export const describeBillingError = (errorCode: BillingErrorCode | null): string | null =>
  errorCode === null ? null : toBillingErrorMessage(errorCode);

/** 결제를 시작할 수 없을 때의 안내. 시작할 수 있으면 null */
export const describeCheckoutUnavailable = (checkout: BillingCheckout): string | null => {
  if (checkout.isReady) {
    return null;
  }

  if (checkout.mode === BillingCheckoutMode.EXTERNAL_SITE) {
    return '이 앱에서는 웹 구독 화면을 열 수 없습니다(웹 버전 주소가 설정되지 않음). Trail Studio 웹 버전에서 같은 계정으로 로그인해 구독을 관리해 주세요.';
  }

  return toBillingErrorMessage(BillingErrorCode.NOT_CONFIGURED);
};
