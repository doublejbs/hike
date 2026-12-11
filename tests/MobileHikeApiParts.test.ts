import { describe, expect, it } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { toBillingErrorCode } from '@shared/billing/BillingRequestError';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { serializeGpx } from '@shared/domain/gpx/GpxCodec';
import { buildGpxFileName } from '@shared/domain/gpx/GpxFileRules';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { validateRoutePlan } from '@shared/validation/InputValidator';
import {
  MOBILE_GPX_IMPORT_UNSUPPORTED_MESSAGE,
  createMobileGpxApi,
  createMobileReadOnlyBillingApi,
  createMobileSiteLinks,
} from '@mobile/MobileHikeApiParts';
import { ShareFileResult } from '@mobile/model/ShareFileResult';
import type { ShareFileRequest, ShareFilePort } from '@mobile/port/ShareFilePort';

const PLAN: RoutePlan = {
  id: 'plan-1',
  name: '북한산/백운대 코스',
  mountain: {
    id: 'bukhansan',
    name: '북한산',
    elevation: 836,
    region: '서울',
    summit: { lat: 37.6586, lng: 126.978 },
  },
  waypoints: [],
  path: [
    { lat: 37.6, lng: 126.98, elevation: 120 },
    { lat: 37.61, lng: 126.98, elevation: 480 },
    { lat: 37.62, lng: 126.98, elevation: 720 },
  ],
  departure: '2026-12-07T07:00:00.000Z',
  memo: '',
  createdAt: '2026-12-07T00:00:00.000Z',
  updatedAt: '2026-12-07T00:00:00.000Z',
};

describe('MobileHikeApi 부품', () => {
  describe('GPX (createMobileGpxApi)', () => {
    const createFakeSharePort = (result: ShareFileResult | Error) => {
      const requests: ShareFileRequest[] = [];
      const port: ShareFilePort = {
        shareTextFile: async (request) => {
          requests.push(request);

          if (result instanceof Error) {
            throw result;
          }

          return result;
        },
      };

      return { port, requests };
    };

    it('검증한 계획의 GPX·파일 이름·MIME 형식을 공유 포트에 넘기고, 공유하면 파일 이름을 돌려준다', async () => {
      const { port, requests } = createFakeSharePort(ShareFileResult.SHARED);
      const gpx = createMobileGpxApi(port);

      const result = await gpx.exportGpx(PLAN);

      expect(result).toBe(buildGpxFileName(PLAN.name));
      expect(requests).toHaveLength(1);

      const [request] = requests as [ShareFileRequest];

      expect(request.content).toBe(serializeGpx(validateRoutePlan(PLAN)));
      expect(request.fileName).toBe(buildGpxFileName(PLAN.name));
      expect(request.fileName.endsWith('.gpx')).toBe(true);
      expect(request.dialogTitle).toBe('GPX 내보내기');
    });

    it('공유 시트를 닫으면(CANCELLED) null', async () => {
      const { port } = createFakeSharePort(ShareFileResult.CANCELLED);

      await expect(createMobileGpxApi(port).exportGpx(PLAN)).resolves.toBeNull();
    });

    it('공유 포트 오류는 그대로 reject 한다', async () => {
      const failure = new Error('파일을 쓰지 못했습니다.');
      const { port } = createFakeSharePort(failure);

      await expect(createMobileGpxApi(port).exportGpx(PLAN)).rejects.toBe(failure);
    });

    it('잘못된 계획은 공유 전에 reject 한다', async () => {
      const { port, requests } = createFakeSharePort(ShareFileResult.SHARED);
      const invalidPlan = { ...PLAN, path: [{ lat: 'x', lng: 126.98, elevation: 1 }] } as unknown as RoutePlan;

      await expect(createMobileGpxApi(port).exportGpx(invalidPlan)).rejects.toThrow();
      expect(requests).toHaveLength(0);
    });

    it('GPX 가져오기는 한글 안내로 reject 한다', async () => {
      const { port } = createFakeSharePort(ShareFileResult.SHARED);

      expect(MOBILE_GPX_IMPORT_UNSUPPORTED_MESSAGE).toBe('모바일 앱에서는 GPX 가져오기를 지원하지 않습니다.');
      await expect(createMobileGpxApi(port).importGpx()).rejects.toThrow(MOBILE_GPX_IMPORT_UNSUPPORTED_MESSAGE);
    });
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
      customerPhone: null,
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
