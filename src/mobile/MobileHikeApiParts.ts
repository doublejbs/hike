import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { BillingRequestError } from '@shared/billing/BillingRequestError';
import { serializeGpx } from '@shared/domain/gpx/GpxCodec';
import { buildGpxFileName } from '@shared/domain/gpx/GpxFileRules';
import type { HikeApi } from '@shared/ipc/HikeApi';
import { validateRoutePlan } from '@shared/validation/InputValidator';
import {
  buildPrivacyPolicyUrl,
  buildTermsUrl,
  buildTrailTileBaseUrl,
} from '@shared/validation/PublicSiteUrl';
import { ShareFileResult } from './model/ShareFileResult';
import type { ShareFilePort } from './port/ShareFilePort';

/** 모바일에서 GPX 가져오기를 부를 때의 안내 */
export const MOBILE_GPX_IMPORT_UNSUPPORTED_MESSAGE = '모바일 앱에서는 GPX 가져오기를 지원하지 않습니다.';

/** 공유 시트 제목 (Android) */
const GPX_SHARE_DIALOG_TITLE = 'GPX 내보내기';

export type MobileSiteLinks = Pick<HikeApi, 'getPrivacyPolicyUrl' | 'getTermsUrl'> & {
  /** 국내 등산로 타일 기준 주소 (`<공개 웹 주소>/trail-tiles/v1/`). 없거나 잘못되면 null (Overpass만 쓴다) */
  trailTileBaseUrl: string | null;
};

/**
 * GPX: 내보내기는 검증 → GPX 생성(공용 serializeGpx) → OS 공유 시트. 공유하면 파일 이름, 시트를 닫으면 null.
 * 가져오기는 지원하지 않아 한글 안내로 reject 한다 (docs/MobileSpec.md 13.4).
 */
export const createMobileGpxApi = (sharePort: ShareFilePort): Pick<HikeApi, 'exportGpx' | 'importGpx'> => ({
  exportGpx: async (plan) => {
    const validPlan = validateRoutePlan(plan);
    const fileName = buildGpxFileName(validPlan.name);
    const result = await sharePort.shareTextFile({
      fileName,
      content: serializeGpx(validPlan),
      dialogTitle: GPX_SHARE_DIALOG_TITLE,
    });

    return result === ShareFileResult.SHARED ? fileName : null;
  },
  importGpx: async () => {
    throw new Error(MOBILE_GPX_IMPORT_UNSUPPORTED_MESSAGE);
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
