import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { createCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { loadSubscription } from '@renderer/cloud/SubscriptionService';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import { SubscriptionNotice } from '@renderer/model/SubscriptionNotice';
import { FREE_PLAN_LIMIT_MESSAGE } from '@renderer/service/PlanLimitMessage';
import { deletePlan, exportCurrentGpx, saveCurrentPlan } from '@renderer/service/PlanService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { showToast } from '@renderer/state/ToastStore';
import { createFakeGateway, createMountainFixture, createPlanFixture } from './CloudFakes';
import { createSubscriptionRow } from './SubscriptionFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/map/CameraMoves', () => ({ fitToPath: vi.fn() }));
vi.mock('@renderer/service/MountainService', () => ({ selectMountain: vi.fn(async () => undefined) }));
vi.mock('@renderer/service/RouteService', () => ({
  analyzeRoute: vi.fn(async () => undefined),
  reattachWaypointsToGraph: vi.fn(),
}));

/** 저장할 수 있는 경로 (planId가 있으면 기존 계획 수정) */
const prepareRoute = (planId: string | null = null) => {
  useExploreStore.getState().setMountain(createMountainFixture('bukhan'));
  useRouteStore.setState({
    planId,
    path: [
      { lng: 127, lat: 37.5, elevation: 100 },
      { lng: 127.01, lat: 37.51, elevation: 200 },
    ],
    analysisState: LoadState.READY,
  });
};

const THREE_PLANS = ['a', 'b', 'c'].map((id) => createPlanFixture(id));

describe('무료 계정의 계획 저장 한도 (F14)', () => {
  let fake: ReturnType<typeof createFakeGateway>;

  beforeEach(() => {
    fake = createFakeGateway();
    resetUserData();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
    vi.mocked(showToast).mockClear();
  });

  afterEach(() => {
    setActiveCloudSession(null);
    vi.unstubAllGlobals();
  });

  it('구독 상태·목록을 모두 읽었고 무료이며 이미 3개면 새 저장을 보내지 않고 안내와 구독 화면을 연다', async () => {
    await loadSubscription();
    usePlanStore.getState().setPlans(THREE_PLANS, LoadState.READY);
    prepareRoute();

    await saveCurrentPlan();

    expect(fake.operationsOf(CloudTable.PLANS)).toEqual([]);
    expect(showToast).not.toHaveBeenCalled();
    expect(useSubscriptionStore.getState()).toMatchObject({
      isDialogOpen: true,
      notice: SubscriptionNotice.PLAN_LIMIT,
    });
    expect(FREE_PLAN_LIMIT_MESSAGE).toContain('3개');
    expect(FREE_PLAN_LIMIT_MESSAGE).toContain('200개');
  });

  it('기존 계획의 수정은 한도와 관계없이 저장한다', async () => {
    await loadSubscription();
    usePlanStore.getState().setPlans(THREE_PLANS, LoadState.READY);
    prepareRoute('b');

    await saveCurrentPlan();

    expect(fake.operationsOf(CloudTable.PLANS)).toContain('upsert');
    expect(useSubscriptionStore.getState().isDialogOpen).toBe(false);
  });

  it('기존 계획의 삭제는 막지 않는다', async () => {
    await loadSubscription();
    usePlanStore.getState().setPlans(THREE_PLANS, LoadState.READY);

    await deletePlan('a');

    expect(fake.operationsOf(CloudTable.PLANS)).toContain('delete');
  });

  it('구독자는 3개를 넘어도 새로 저장한다', async () => {
    fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);
    await loadSubscription();
    usePlanStore.getState().setPlans(THREE_PLANS, LoadState.READY);
    prepareRoute();

    await saveCurrentPlan();

    expect(fake.operationsOf(CloudTable.PLANS)).toContain('upsert');
  });

  it('구독 상태를 읽지 못했으면 미리 막지 않고 서버 판정에 맡긴다', async () => {
    fake.failNext('select', CloudErrorKind.NETWORK);
    await loadSubscription();
    usePlanStore.getState().setPlans(THREE_PLANS, LoadState.READY);
    prepareRoute();

    await saveCurrentPlan();

    expect(fake.operationsOf(CloudTable.PLANS)).toContain('upsert');
  });
});

describe('GPX 내보내기 잠금 (F14)', () => {
  beforeEach(() => {
    resetUserData();
    setActiveCloudSession(createCloudSession('user-1', createFakeGateway().gateway));
  });

  afterEach(() => {
    setActiveCloudSession(null);
    vi.unstubAllGlobals();
  });

  it('구독자가 아니면 내보내지 않고 구독 화면을 연다', async () => {
    const exportGpx = vi.fn(async () => 'route.gpx');

    vi.stubGlobal('window', { hike: { exportGpx } });
    prepareRoute();

    await exportCurrentGpx();

    expect(exportGpx).not.toHaveBeenCalled();
    expect(useSubscriptionStore.getState().isDialogOpen).toBe(true);
  });
});
