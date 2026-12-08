import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { SubscriptionStatus } from '@shared/billing/SubscriptionStatus';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import type { Mountain } from '@shared/model/Mountain';
import { createCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import { SubscriptionNotice } from '@renderer/model/SubscriptionNotice';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { FREE_PLAN_LIMIT_MESSAGE } from '@renderer/service/PlanLimitMessage';
import { analyzeRoute } from '@renderer/service/RouteService';
import {
  deletePlan,
  importGpxRoute,
  loadPlan,
  refreshPlans,
  saveCurrentPlan,
} from '@renderer/service/PlanService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { clearToasts, showToast } from '@renderer/state/ToastStore';
import { describeSubscriptionNotice } from '@renderer/ui/billing/SubscriptionDisplay';
import { at, createFakeGateway, createMountainFixture, createPlanFixture, flushPromises } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/map/CameraMoves', () => ({ fitToPath: vi.fn() }));
vi.mock('@renderer/service/MountainService', () => ({ selectMountain: vi.fn(async () => undefined) }));
vi.mock('@renderer/service/RouteService', () => ({
  analyzeRoute: vi.fn(async () => undefined),
  reattachWaypointsToGraph: vi.fn(),
}));

const GPX_XML =
  '<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>테스트</name><trkseg>' +
  '<trkpt lat="37.65" lon="126.98"><ele>100</ele></trkpt><trkpt lat="37.66" lon="126.99"><ele>200</ele></trkpt>' +
  '</trkseg></trk></gpx>';

/** 경로 하나를 그린 상태로 만든다 (저장 가능) */
const prepareRoute = (mountain: Mountain) => {
  useExploreStore.getState().setMountain(mountain);
  useRouteStore.setState({
    path: [
      { lng: 127, lat: 37.5, elevation: 100 },
      { lng: 127.01, lat: 37.51, elevation: 200 },
    ],
    analysisState: LoadState.READY,
  });
};

/** 정해 둔 때에 끝나는 비동기 작업 */
const createDeferred = () => {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
};

describe('PlanService — 계정 계획 흐름', () => {
  let fake: ReturnType<typeof createFakeGateway>;

  beforeEach(() => {
    fake = createFakeGateway();
    resetUserData();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
    vi.mocked(showToast).mockClear();
    vi.mocked(analyzeRoute).mockReset();
    vi.mocked(analyzeRoute).mockImplementation(async () => undefined);
  });

  afterEach(() => {
    setActiveCloudSession(null);
    vi.unstubAllGlobals();
  });

  it('목록을 읽지 못하면 빈 목록 대신 오류 상태로 두고 안내한다', async () => {
    usePlanStore.getState().setPlans([createPlanFixture('old')], LoadState.READY);
    fake.failNext('select', CloudErrorKind.NETWORK);

    await refreshPlans();

    expect(usePlanStore.getState().listState).toBe(LoadState.ERROR);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('네트워크'), ToastLevel.DANGER);
  });

  it('동시에 새로 고칠 때 늦게 끝난 앞 요청의 실패가 뒤 요청의 성공을 덮지 않는다', async () => {
    fake.setRows(CloudTable.PLANS, [{ id: 'a', data: createPlanFixture('a', at(1)), updated_at: at(1) }]);

    const hold = fake.holdNext('select');
    const first = refreshPlans();

    await flushPromises();
    await refreshPlans();
    fake.failNext('select', CloudErrorKind.NETWORK);
    hold.release();
    await first;

    expect(usePlanStore.getState().listState).toBe(LoadState.READY);
    expect(usePlanStore.getState().plans.map((plan) => plan.id)).toEqual(['a']);
  });

  it('구독자의 저장이 개수 한도로 거부되면 분류에 맞는 안내를 보여준다', async () => {
    useSubscriptionStore.getState().setLoaded(
      {
        planInterval: PlanInterval.MONTH,
        status: SubscriptionStatus.ACTIVE,
        currentPeriodStart: '2026-01-01T00:00:00.000Z',
        currentPeriodEnd: '2999-01-01T00:00:00.000Z',
        nextChargeAt: null,
        cardIssuerCode: null,
        cardNumberMasked: null,
      },
      Date.now(),
      false,
    );
    prepareRoute(createMountainFixture('bukhan'));
    fake.failNext('upsert', CloudErrorKind.LIMIT_EXCEEDED);

    await saveCurrentPlan();

    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('개수'), ToastLevel.DANGER);
    expect(useSubscriptionStore.getState().isDialogOpen).toBe(false);
  });

  it('무료 계정의 저장이 개수 한도로 거부되면 무료 한도 안내와 구독 화면을 연다', async () => {
    prepareRoute(createMountainFixture('bukhan'));
    fake.failNext('upsert', CloudErrorKind.LIMIT_EXCEEDED);

    await saveCurrentPlan();

    // 오버레이 뒤에 깔리는 토스트는 띄우지 않고 대화상자 안내만 (문구는 PLAN_LIMIT 안내 = FREE_PLAN_LIMIT_MESSAGE)
    expect(showToast).not.toHaveBeenCalled();
    expect(describeSubscriptionNotice(SubscriptionNotice.PLAN_LIMIT)).toBe(FREE_PLAN_LIMIT_MESSAGE);
    expect(useSubscriptionStore.getState()).toMatchObject({
      isDialogOpen: true,
      notice: SubscriptionNotice.PLAN_LIMIT,
    });
  });

  it('저장 중 계정이 바뀌면 경로 메타·토스트를 건드리지 않는다', async () => {
    prepareRoute(createMountainFixture('bukhan'));

    const hold = fake.holdNext('upsert');
    const pending = saveCurrentPlan();

    await flushPromises();
    setActiveCloudSession(createCloudSession('user-2', createFakeGateway().gateway));
    hold.release();
    await pending;

    expect(useRouteStore.getState().planId).toBeNull();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('삭제 중 계정이 바뀌면 토스트를 띄우지 않는다', async () => {
    const hold = fake.holdNext('delete');
    const pending = deletePlan('a');

    await flushPromises();
    setActiveCloudSession(null);
    hold.release();
    await pending;

    expect(showToast).not.toHaveBeenCalled();
  });

  it('계획을 불러오는 중 계정이 바뀌면 완료 토스트를 띄우지 않는다', async () => {
    const analysis = createDeferred();

    vi.mocked(analyzeRoute).mockImplementationOnce(async () => analysis.promise);

    const pending = loadPlan(createPlanFixture('a'));

    await flushPromises();
    setActiveCloudSession(createCloudSession('user-2', createFakeGateway().gateway));
    resetUserData();
    analysis.resolve();
    await pending;

    expect(showToast).not.toHaveBeenCalled();
    expect(analyzeRoute).toHaveBeenCalledTimes(1);
  });

  it('GPX 파일을 고르는 동안 계정이 바뀌면 경로를 올리지 않는다', async () => {
    const dialog = createDeferred();

    vi.stubGlobal('window', {
      hike: {
        importGpx: vi.fn(async () => {
          await dialog.promise;

          return GPX_XML;
        }),
      },
    });

    const pending = importGpxRoute();

    await flushPromises();
    setActiveCloudSession(null);
    dialog.resolve();
    await pending;

    expect(useRouteStore.getState().path).toEqual([]);
    expect(analyzeRoute).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('사용자 데이터 초기화는 토스트도 비운다', () => {
    vi.mocked(clearToasts).mockClear();
    resetUserData();

    expect(clearToasts).toHaveBeenCalled();
  });
});
