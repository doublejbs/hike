import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { BillingRequestError } from '@shared/billing/BillingRequestError';
import type { HikeApi } from '@shared/ipc/HikeApi';
import {
  buildPrivacyPolicyUrl,
  buildTermsUrl,
  buildTrailTileBaseUrl,
} from '@shared/validation/PublicSiteUrl';

/** M0에서 GPX 내보내기·가져오기를 부를 때의 안내 (M3에서 공유 시트로 지원) */
export const MOBILE_GPX_UNSUPPORTED_MESSAGE = '모바일 앱에서는 아직 지원하지 않습니다.';

export type MobileSiteLinks = Pick<HikeApi, 'getPrivacyPolicyUrl' | 'getTermsUrl'> & {
  /** 국내 등산로 타일 기준 주소 (`<공개 웹 주소>/trail-tiles/v1/`). 없거나 잘못되면 null (Overpass만 쓴다) */
  trailTileBaseUrl: string | null;
};

/** GPX 내보내기·가져오기: M0에서는 지원하지 않아 한글 안내로 reject 한다 */
export const createMobileUnsupportedGpxApi = (): Pick<HikeApi, 'exportGpx' | 'importGpx'> => ({
  exportGpx: async () => {
    throw new Error(MOBILE_GPX_UNSUPPORTED_MESSAGE);
  },
  importGpx: async () => {
    throw new Error(MOBILE_GPX_UNSUPPORTED_MESSAGE);
  },
});

/**
 * 결제: 데스크탑과 같이 읽기 전용(EXTERNAL_SITE)이며 앱 안 결제창은 NOT_CONFIGURED로 거부한다.
 * 데스크탑과 달리 외부 구독 화면 주소를 주지 않는다 — 앱 스토어 정책상 앱에서 외부 결제로 안내하지 않는다(isReady false).
 */
export const createMobileReadOnlyBillingApi = (): Pick<
  HikeApi,
  'getBillingCheckout' | 'requestBillingAuth'
> => ({
  getBillingCheckout: () => ({
    mode: BillingCheckoutMode.EXTERNAL_SITE,
    isReady: false,
    subscribePageUrl: null,
  }),
  requestBillingAuth: async () => {
    throw new BillingRequestError(BillingErrorCode.NOT_CONFIGURED);
  },
});

/** 개인정보처리방침·이용약관·등산로 타일 주소: 데스크탑과 같은 함수로 VITE_PUBLIC_SITE_URL에서 만든다 */
export const createMobileSiteLinks = (publicSiteUrl: unknown): MobileSiteLinks => {
  const privacyPolicyUrl = buildPrivacyPolicyUrl(publicSiteUrl);
  const termsUrl = buildTermsUrl(publicSiteUrl);

  return {
    getPrivacyPolicyUrl: () => privacyPolicyUrl,
    getTermsUrl: () => termsUrl,
    trailTileBaseUrl: buildTrailTileBaseUrl(publicSiteUrl),
  };
};
