import { describe, expect, it } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { toBillingErrorCode } from '@shared/billing/BillingRequestError';
import { PlanInterval } from '@shared/billing/PlanInterval';
import {
  MOBILE_GPX_UNSUPPORTED_MESSAGE,
  createMobileReadOnlyBillingApi,
  createMobileSiteLinks,
  createMobileUnsupportedGpxApi,
} from '@mobile/MobileHikeApiParts';
import type { RoutePlan } from '@shared/model/RoutePlan';

const PLAN: RoutePlan = {
  id: 'plan-1',
  name: '계획',
  mountain: {
    id: 'bukhansan',
    name: '북한산',
    elevation: 836,
    region: '서울',
    summit: { lat: 37.6586, lng: 126.978 },
  },
  waypoints: [],
  path: [],
  departure: '2026-12-07T07:00:00.000Z',
  memo: '',
  createdAt: '2026-12-07T00:00:00.000Z',
  updatedAt: '2026-12-07T00:00:00.000Z',
};

describe('MobileHikeApi 부품', () => {
  it('GPX 내보내기·가져오기는 M0에서 지원하지 않는다', async () => {
    const gpx = createMobileUnsupportedGpxApi();

    expect(MOBILE_GPX_UNSUPPORTED_MESSAGE).toBe('모바일 앱에서는 아직 지원하지 않습니다.');
    await expect(gpx.exportGpx(PLAN)).rejects.toThrow(MOBILE_GPX_UNSUPPORTED_MESSAGE);
    await expect(gpx.importGpx()).rejects.toThrow(MOBILE_GPX_UNSUPPORTED_MESSAGE);
  });

  it('결제는 읽기 전용 — 앱 안 결제창·외부 구독 링크 없이 NOT_CONFIGURED로 거부한다', async () => {
    const billing = createMobileReadOnlyBillingApi();

    expect(billing.getBillingCheckout()).toEqual({
      mode: BillingCheckoutMode.EXTERNAL_SITE,
      isReady: false,
      subscribePageUrl: null,
    });

    const request = billing.requestBillingAuth({
      customerKey: 'customer',
      interval: PlanInterval.MONTH,
      customerEmail: null,
      customerName: null,
    });

    await expect(request).rejects.toThrow(/[가-힣]/);
    expect(toBillingErrorCode(await request.catch((error: unknown) => error))).toBe(
      BillingErrorCode.NOT_CONFIGURED,
    );
  });

  it('개인정보처리방침·이용약관·등산로 타일 주소는 VITE_PUBLIC_SITE_URL에서 만든다', () => {
    const links = createMobileSiteLinks('https://ridgeline.example/app');

    expect(links.getPrivacyPolicyUrl()).toBe('https://ridgeline.example/app/Privacy.html');
    expect(links.getTermsUrl()).toBe('https://ridgeline.example/app/Terms.html');
    expect(links.trailTileBaseUrl).toBe('https://ridgeline.example/app/trail-tiles/v1/');
  });

  it('공개 웹 주소가 없거나 잘못되면 모두 null', () => {
    for (const value of [undefined, '', 'http://ridgeline.example', 'https://ridgeline.example/?x=1', 3]) {
      const links = createMobileSiteLinks(value);

      expect(links.getPrivacyPolicyUrl()).toBeNull();
      expect(links.getTermsUrl()).toBeNull();
      expect(links.trailTileBaseUrl).toBeNull();
    }
  });
});
