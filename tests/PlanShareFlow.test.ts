import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import type { Mountain } from '@shared/model/Mountain';
import { PlanShareRole } from '@shared/share/PlanShareRole';
import type { CloudGateway } from '@renderer/cloud/CloudGateway';
import { createCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudRpc } from '@renderer/cloud/CloudRpc';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { PLAN_SHARE_PENDING_STORAGE_KEY } from '@renderer/cloud/PlanSharePending';
import { PlanShareRepository } from '@renderer/cloud/PlanShareRepository';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { LoadState } from '@renderer/model/LoadState';
import { PlanSaveTarget } from '@renderer/model/PlanSaveTarget';
import { PlanShareAvailability } from '@renderer/model/PlanShareAvailability';
import { PlanShareBannerKind } from '@renderer/model/PlanShareBannerKind';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { selectMountain } from '@renderer/service/MountainService';
import {
  capturePlanShareLaunch,
  copyPlanShareLink,
  isPlanShareEnabling,
  joinCurrentPlanShare,
  openPlanShareDialog,
  openPlanShareFromLocation,
  openPlanShareLink,
  refreshCurrentPlanShare,
  refreshSharedPlans,
  requestPlanShareEditLogin,
  rotatePlanShareEditLink,
  setPlanShareEditEnabled,
  setPlanShareViewEnabled,
  takePendingPlanShareToken,
  turnOffCorruptedPlanShare,
} from '@renderer/service/PlanShareService';
import { loadPlan, refreshPlans, saveCurrentPlan, toPlanCopy } from '@renderer/service/PlanService';
import { useAccountStore } from '@renderer/state/AccountStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import type { CurrentPlanShare } from '@renderer/state/PlanShareStore';
import { usePlanShareStore } from '@renderer/state/PlanShareStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { showToast } from '@renderer/state/ToastStore';
import { PAID_FEATURE_DESCRIPTIONS, PAID_FEATURE_LABELS } from '@renderer/ui/billing/SubscriptionDisplay';
import {
  PLAN_SHARE_BANNER_TEXTS,
  PLAN_SHARE_OPEN_FAILED_MESSAGE,
  PLAN_SHARE_UNSAVED_MESSAGE,
  formatEditorCount,
  resolvePlanSaveTarget,
  resolvePlanShareAvailability,
  resolvePlanShareBanner,
} from '@renderer/util/PlanShareDisplay';
import { PLUS_SUMMARY_MESSAGE } from '@renderer/service/PlanLimitMessage';
import { createFakeGateway, createMountainFixture, createPlanFixture, flushPromises } from './CloudFakes';

const shareGateway = vi.hoisted(() => ({ current: null as CloudGateway | null }));

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/map/CameraMoves', () => ({ fitToPath: vi.fn() }));
vi.mock('@renderer/service/MountainService', () => ({ selectMountain: vi.fn(async () => undefined) }));
vi.mock('@renderer/service/RouteService', () => ({
  analyzeRoute: vi.fn(async () => undefined),
  reattachWaypointsToGraph: vi.fn(),
}));
vi.mock('@renderer/cloud/PlanShareAccess', () => ({
  getPlanShareRepository: vi.fn(async () =>
    shareGateway.current ? new PlanShareRepository(shareGateway.current) : null,
  ),
}));

const VIEW_TOKEN = '1'.repeat(64);
const NOW = Date.parse('2026-12-09T01:00:00Z');
const EDIT_TOKEN = 'e'.repeat(64);
const SHARED_PLAN = {
  ...createPlanFixture('shared-plan'),
  name: '공유 계획',
  path: [
    { lng: 127, lat: 37.5, elevation: 100 },
    { lng: 127.01, lat: 37.51, elevation: 200 },
  ],
  waypoints: [
    { lng: 127, lat: 37.5 },
    { lng: 127.01, lat: 37.51 },
  ],
};

const openRow = (overrides: Record<string, unknown> = {}) => ({
  data: SHARED_PLAN,
  updated_at: '2026-12-09T01:00:00+00:00',
  role: 'view',
  needs_login: false,
  is_editor_full: false,
  is_owner: false,
  can_join: false,
  ...overrides,
});

const shareOf = (overrides: Partial<CurrentPlanShare> = {}): CurrentPlanShare => ({
  token: EDIT_TOKEN,
  role: PlanShareRole.EDIT,
  needsLogin: false,
  isEditorFull: false,
  isOwner: false,
  canJoin: false,
  planId: 'shared-plan',
  updatedAt: '2026-12-09T01:00:00+00:00',
  ...overrides,
});

/** 경로 하나를 그린 상태로 만든다 (저장 가능) */
const prepareRoute = (mountain: Mountain, planId: string | null = null) => {
  useExploreStore.getState().setMountain(mountain);
  useRouteStore.setState({
    planId,
    path: [
      { lng: 127, lat: 37.5, elevation: 100 },
      { lng: 127.01, lat: 37.51, elevation: 200 },
    ],
    analysisState: LoadState.READY,
  });
};

const createMemoryStorage = () => {
  const items = new Map<string, string>();

  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
    removeItem: (key: string) => {
      items.delete(key);
    },
  };
};

describe('계획 공유 — 표시·판정 (F31)', () => {
  it('저장 분기: 공유 아님·주인 → 평소, 수정 가능 → 공유 저장, 읽기 전용 → 복사', () => {
    expect(resolvePlanSaveTarget(null)).toBe(PlanSaveTarget.OWN);
    expect(resolvePlanSaveTarget(shareOf({ isOwner: true }))).toBe(PlanSaveTarget.OWN);
    expect(resolvePlanSaveTarget(shareOf())).toBe(PlanSaveTarget.SHARED);
    expect(resolvePlanSaveTarget(shareOf({ role: PlanShareRole.VIEW }))).toBe(PlanSaveTarget.COPY);
    expect(resolvePlanSaveTarget(shareOf({ role: PlanShareRole.VIEW, needsLogin: true }))).toBe(
      PlanSaveTarget.COPY,
    );
  });

  it('배너 종류와 문구', () => {
    expect(resolvePlanShareBanner(null)).toBeNull();
    expect(resolvePlanShareBanner(shareOf({ isOwner: true }))).toBeNull();
    expect(resolvePlanShareBanner(shareOf())).toBe(PlanShareBannerKind.EDITABLE);
    expect(resolvePlanShareBanner(shareOf({ role: PlanShareRole.VIEW }))).toBe(PlanShareBannerKind.VIEW_ONLY);
    expect(resolvePlanShareBanner(shareOf({ role: PlanShareRole.VIEW, needsLogin: true }))).toBe(
      PlanShareBannerKind.LOGIN_TO_EDIT,
    );
    expect(resolvePlanShareBanner(shareOf({ role: PlanShareRole.VIEW, isEditorFull: true }))).toBe(
      PlanShareBannerKind.EDITOR_FULL,
    );
    expect(resolvePlanShareBanner(shareOf({ role: PlanShareRole.VIEW, canJoin: true }))).toBe(
      PlanShareBannerKind.CAN_JOIN,
    );
    expect(PLAN_SHARE_BANNER_TEXTS[PlanShareBannerKind.CAN_JOIN].description).toBe(
      '이 계획을 함께 수정할 수 있습니다',
    );
    expect(PLAN_SHARE_BANNER_TEXTS[PlanShareBannerKind.VIEW_ONLY].title).toBe('공유받은 계획 · 읽기 전용');
    expect(PLAN_SHARE_BANNER_TEXTS[PlanShareBannerKind.LOGIN_TO_EDIT].description).toBe(
      '로그인하면 이 계획을 수정할 수 있습니다',
    );
    expect(PLAN_SHARE_BANNER_TEXTS[PlanShareBannerKind.EDITOR_FULL].description).toBe(
      '편집자가 가득 찼습니다(20명). 읽기 전용으로 엽니다.',
    );
    expect(PLAN_SHARE_BANNER_TEXTS[PlanShareBannerKind.EDITABLE].title).toBe('공유받은 계획 · 수정 가능');
    expect(PLAN_SHARE_BANNER_TEXTS[PlanShareBannerKind.EDITABLE].description).toBe(
      '저장하면 모두에게 반영됩니다(나중 저장이 덮어씁니다)',
    );
    expect(formatEditorCount(3)).toBe('편집자 3명');
  });

  it('링크 창 열 수 있는지: 비로그인 → 로그인, 저장 안 됨 → 저장 안내', () => {
    expect(resolvePlanShareAvailability({ isSignedIn: false, planId: 'a', savedPlanIds: ['a'] })).toBe(
      PlanShareAvailability.SIGNED_OUT,
    );
    expect(resolvePlanShareAvailability({ isSignedIn: true, planId: null, savedPlanIds: ['a'] })).toBe(
      PlanShareAvailability.UNSAVED,
    );
    expect(resolvePlanShareAvailability({ isSignedIn: true, planId: 'b', savedPlanIds: ['a'] })).toBe(
      PlanShareAvailability.UNSAVED,
    );
    expect(resolvePlanShareAvailability({ isSignedIn: true, planId: 'a', savedPlanIds: ['a'] })).toBe(
      PlanShareAvailability.READY,
    );
  });

  it('새로 켜기 판정은 서버와 같다: 꺼져 있던 링크를 켬·수정 링크 새로 만들기만 (끄기·유지는 아님)', () => {
    const both = { viewToken: VIEW_TOKEN, editToken: EDIT_TOKEN, editorCount: 1 };
    const viewOnly = { viewToken: VIEW_TOKEN, editToken: null, editorCount: 0 };
    const change = (isViewEnabled: boolean, isEditEnabled: boolean, shouldRotateEdit = false) => ({
      isViewEnabled,
      isEditEnabled,
      shouldRotateEdit,
    });

    expect(isPlanShareEnabling(both, change(true, false))).toBe(false);
    expect(isPlanShareEnabling(both, change(false, true))).toBe(false);
    expect(isPlanShareEnabling(both, change(true, true))).toBe(false);
    expect(isPlanShareEnabling(both, change(false, false))).toBe(false);
    expect(isPlanShareEnabling(viewOnly, change(true, false))).toBe(false);
    expect(isPlanShareEnabling(viewOnly, change(true, true))).toBe(true);
    expect(isPlanShareEnabling(both, change(true, true, true))).toBe(true);
    expect(isPlanShareEnabling(null, change(true, false))).toBe(true);
    expect(isPlanShareEnabling(null, change(false, false))).toBe(false);
  });

  it('PLAN_SHARE는 Plus 기능 "계획 공유"', () => {
    expect(PaidFeature.PLAN_SHARE).toBe('PLAN_SHARE');
    expect(PAID_FEATURE_LABELS[PaidFeature.PLAN_SHARE]).toBe('계획 공유');
    expect(PAID_FEATURE_DESCRIPTIONS[PaidFeature.PLAN_SHARE]).toContain('Trail Studio Plus');
    expect(PLUS_SUMMARY_MESSAGE).toContain('계획 공유');
  });

  it('복사는 공유 계획 id를 그대로 쓰지 않는다', () => {
    const plan = createPlanFixture('shared-plan');

    expect(toPlanCopy(plan, 'shared-plan').id).not.toBe('shared-plan');
    expect(toPlanCopy(createPlanFixture('mine'), 'shared-plan').id).toBe('mine');
  });
});

describe('계획 공유 — 링크 열기·저장·리셋 (F31)', () => {
  let fake: ReturnType<typeof createFakeGateway>;

  beforeEach(() => {
    fake = createFakeGateway();
    shareGateway.current = fake.gateway;
    resetUserData();
    useSubscriptionStore.getState().reset();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
    vi.mocked(showToast).mockClear();
  });

  afterEach(() => {
    setActiveCloudSession(null);
    shareGateway.current = null;
  });

  it('보기 링크로 열면 planId를 비워 두고 공유 상태를 스토어에 둔다', async () => {
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow()]);

    await openPlanShareLink(VIEW_TOKEN);

    expect(useRouteStore.getState().planId).toBeNull();
    expect(useRouteStore.getState().name).toBe('공유 계획');
    expect(usePlanShareStore.getState().current).toEqual({
      token: VIEW_TOKEN,
      role: PlanShareRole.VIEW,
      needsLogin: false,
      isEditorFull: false,
      isOwner: false,
      canJoin: false,
      planId: 'shared-plan',
      updatedAt: '2026-12-09T01:00:00+00:00',
    });
  });

  it('받은 data가 검증을 통과하지 못하면 열지 않고 같은 안내를 보인다', async () => {
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow({ data: { ...SHARED_PLAN, path: 'x' } })]);

    await openPlanShareLink(VIEW_TOKEN);

    expect(usePlanShareStore.getState().current).toBeNull();
    expect(useRouteStore.getState().name).toBe('');
    expect(showToast).toHaveBeenCalledWith(PLAN_SHARE_OPEN_FAILED_MESSAGE, ToastLevel.DANGER);
    expect(PLAN_SHARE_OPEN_FAILED_MESSAGE).toBe('공유 링크를 열 수 없습니다. 링크가 꺼졌거나 잘못됐습니다.');
  });

  it('없는 링크·형식이 틀린 토큰은 같은 안내 (형식이 틀리면 서버를 부르지 않는다)', async () => {
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => []);

    await openPlanShareLink(VIEW_TOKEN);
    await openPlanShareLink(null);
    await openPlanShareLink('abc');

    expect(fake.calls).toHaveLength(1);
    expect(vi.mocked(showToast).mock.calls).toEqual([
      [PLAN_SHARE_OPEN_FAILED_MESSAGE, ToastLevel.DANGER],
      [PLAN_SHARE_OPEN_FAILED_MESSAGE, ToastLevel.DANGER],
      [PLAN_SHARE_OPEN_FAILED_MESSAGE, ToastLevel.DANGER],
    ]);
  });

  it('주인이 자기 링크를 열면 내 계획처럼 연다 (공유 상태 없음)', async () => {
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow({ role: 'edit', is_owner: true })]);

    await openPlanShareLink(EDIT_TOKEN);

    expect(useRouteStore.getState().planId).toBe('shared-plan');
    expect(usePlanShareStore.getState().current).toBeNull();
  });

  it('읽기 전용 저장 = 새 id로 내 계획에 복사하고 공유 상태를 지운다', async () => {
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow()]);
    await openPlanShareLink(VIEW_TOKEN);
    prepareRoute(createMountainFixture('bukhan'), useRouteStore.getState().planId);

    await saveCurrentPlan();

    const upserts = fake.calls.filter((call) => call.operation === 'upsert');
    const rows = upserts[0]?.payload.rows as Array<{ id: string }>;

    expect(upserts).toHaveLength(1);
    expect(upserts[0]?.table).toBe(CloudTable.PLANS);
    expect(rows[0]?.id).not.toBe('shared-plan');
    expect(fake.operationsOf(CloudRpc.SAVE_SHARED_PLAN)).toEqual([]);
    expect(usePlanShareStore.getState().current).toBeNull();
    expect(useRouteStore.getState().planId).toBe(rows[0]?.id);
  });

  it('수정 가능 저장 = 공유 저장 rpc (공유 계획 id), 내 계획 저장소에는 쓰지 않는다', async () => {
    fake.setRpcHandler(CloudRpc.SAVE_SHARED_PLAN, () => '2026-12-09T05:00:00+00:00');
    usePlanShareStore.getState().setCurrent(shareOf());
    prepareRoute(createMountainFixture('bukhan'));

    await saveCurrentPlan();

    const saveCall = fake.calls.find((call) => call.table === CloudRpc.SAVE_SHARED_PLAN);

    expect(saveCall?.payload.p_token).toBe(EDIT_TOKEN);
    expect((saveCall?.payload.p_data as { id: string }).id).toBe('shared-plan');
    expect(fake.operationsOf(CloudTable.PLANS)).toEqual([]);
    expect(usePlanShareStore.getState().current?.updatedAt).toBe('2026-12-09T05:00:00+00:00');
    expect(useRouteStore.getState().planId).toBeNull();
  });

  it('공유 저장이 권한 없음으로 거부되면 읽기 전용으로 바꾸고 안내한다', async () => {
    fake.failNext('rpc', CloudErrorKind.SHARE_FORBIDDEN);
    usePlanShareStore.getState().setCurrent(shareOf());
    prepareRoute(createMountainFixture('bukhan'));

    await saveCurrentPlan();

    expect(usePlanShareStore.getState().current?.role).toBe(PlanShareRole.VIEW);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('권한이 없습니다'), ToastLevel.DANGER);
  });

  it('주인이면 평소 저장 (같은 id로 내 계획 덮어쓰기)', async () => {
    usePlanShareStore.getState().setCurrent(shareOf({ isOwner: true }));
    prepareRoute(createMountainFixture('bukhan'), 'shared-plan');

    await saveCurrentPlan();

    const upsert = fake.calls.find((call) => call.operation === 'upsert');

    expect((upsert?.payload.rows as Array<{ id: string }>)[0]?.id).toBe('shared-plan');
    expect(fake.operationsOf(CloudRpc.SAVE_SHARED_PLAN)).toEqual([]);
  });

  it('다른 계획을 불러오거나 사용자 데이터를 초기화하면 공유 상태를 지운다', async () => {
    usePlanShareStore.getState().setCurrent(shareOf());

    await loadPlan(createPlanFixture('mine'));

    expect(usePlanShareStore.getState().current).toBeNull();

    usePlanShareStore.getState().setCurrent(shareOf());
    usePlanShareStore.getState().setReceived([], LoadState.READY);
    resetUserData();

    expect(usePlanShareStore.getState().current).toBeNull();
    expect(usePlanShareStore.getState().receivedState).toBe(LoadState.IDLE);
  });

  it('로그인 뒤 다시 열면 권한만 갱신한다 (지도는 그대로, 이미 편집자면 수정 가능)', async () => {
    usePlanShareStore.getState().setCurrent(shareOf({ role: PlanShareRole.VIEW, needsLogin: true }));
    useRouteStore.setState({ name: '편집 중' });
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow({ role: 'edit' })]);

    await refreshCurrentPlanShare();

    expect(usePlanShareStore.getState().current?.role).toBe(PlanShareRole.EDIT);
    expect(usePlanShareStore.getState().current?.needsLogin).toBe(false);
    expect(useRouteStore.getState().name).toBe('편집 중');
    expect(fake.calls.at(-1)?.payload).toEqual({ p_token: EDIT_TOKEN, p_join: false });
  });

  it('로그인 뒤에도 자동으로 편집자 등록하지 않고 "수정 참여" 배너로 돌아온다', async () => {
    usePlanShareStore.getState().setCurrent(shareOf({ role: PlanShareRole.VIEW, needsLogin: true }));
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow({ can_join: true })]);

    await refreshCurrentPlanShare();

    expect(fake.calls.map((call) => call.payload)).toEqual([{ p_token: EDIT_TOKEN, p_join: false }]);
    expect(resolvePlanShareBanner(usePlanShareStore.getState().current)).toBe(PlanShareBannerKind.CAN_JOIN);
  });

  it('수정 링크를 열면 등록하지 않고, "수정 참여"를 눌러야 편집자로 등록된다', async () => {
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, (args) => [
      openRow(args.p_join === true ? { role: 'edit' } : { can_join: true }),
    ]);

    await openPlanShareLink(EDIT_TOKEN);

    expect(fake.calls.map((call) => call.payload)).toEqual([{ p_token: EDIT_TOKEN, p_join: false }]);
    expect(resolvePlanShareBanner(usePlanShareStore.getState().current)).toBe(PlanShareBannerKind.CAN_JOIN);
    expect(resolvePlanSaveTarget(usePlanShareStore.getState().current)).toBe(PlanSaveTarget.COPY);

    await joinCurrentPlanShare();

    expect(fake.calls.at(-1)?.payload).toEqual({ p_token: EDIT_TOKEN, p_join: true });
    expect(usePlanShareStore.getState().current?.role).toBe(PlanShareRole.EDIT);
    expect(usePlanShareStore.getState().current?.canJoin).toBe(false);
    expect(resolvePlanShareBanner(usePlanShareStore.getState().current)).toBe(PlanShareBannerKind.EDITABLE);
  });

  it('공유받은 계획은 최근 본 산에 남기지 않는다 (주인이 자기 링크를 열면 남긴다)', async () => {
    vi.mocked(selectMountain).mockClear();
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow()]);

    await openPlanShareLink(VIEW_TOKEN);

    expect(vi.mocked(selectMountain).mock.calls.at(-1)?.[1]).toEqual({
      keepRoute: true,
      fly: false,
      shouldRecordRecent: false,
    });

    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow({ role: 'edit', is_owner: true })]);
    await openPlanShareLink(EDIT_TOKEN);

    expect(vi.mocked(selectMountain).mock.calls.at(-1)?.[1]).toEqual({
      keepRoute: true,
      fly: false,
      shouldRecordRecent: true,
    });

    await loadPlan(createPlanFixture('mine'));

    expect(vi.mocked(selectMountain).mock.calls.at(-1)?.[1]).toEqual({
      keepRoute: true,
      fly: false,
      shouldRecordRecent: true,
    });
  });

  it('응답을 기다리는 사이 다른 계획을 열면 늦게 온 공유 링크 응답은 버린다', async () => {
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow()]);

    const hold = fake.holdNext('rpc');
    const opening = openPlanShareLink(VIEW_TOKEN);

    await flushPromises();
    await loadPlan(createPlanFixture('mine'));
    hold.release();
    await opening;

    expect(useRouteStore.getState().planId).toBe('mine');
    expect(usePlanShareStore.getState().current).toBeNull();
  });

  it('공유 링크를 연달아 열면 마지막 것만 연다', async () => {
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, (args) => [
      openRow({ data: { ...SHARED_PLAN, name: args.p_token === VIEW_TOKEN ? '첫 링크' : '둘째 링크' } }),
    ]);

    const hold = fake.holdNext('rpc');
    const first = openPlanShareLink(VIEW_TOKEN);

    await flushPromises();
    await openPlanShareLink(EDIT_TOKEN);
    hold.release();
    await first;

    expect(useRouteStore.getState().name).toBe('둘째 링크');
    expect(usePlanShareStore.getState().current?.token).toBe(EDIT_TOKEN);
  });

  it('앱을 쓰는 중 주소가 바뀌면 작성 중인 경로가 있을 때 먼저 묻는다 (주소는 곧바로 지운다)', async () => {
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow()]);
    useRouteStore.setState({ waypoints: [{ nodeId: null, point: { lng: 127, lat: 37.5 } }] });

    const replaced: string[] = [];
    const questions: string[] = [];
    const openFromLocation = async (isInitial: boolean, answer: boolean) =>
      openPlanShareFromLocation({
        getCurrentUrl: () => `https://trail-studio.vercel.app/#share=${VIEW_TOKEN}`,
        replaceUrl: (url) => replaced.push(url),
        storage: null,
        isSignedIn: true,
        isInitial,
        confirmReplace: (message) => {
          questions.push(message);

          return answer;
        },
      });

    await openFromLocation(false, false);

    expect(questions).toEqual(['공유받은 계획을 열면 지금 작성 중인 경로가 사라집니다. 열까요?']);
    expect(replaced).toEqual(['https://trail-studio.vercel.app/']);
    expect(fake.calls).toEqual([]);

    await openFromLocation(true, false);

    expect(questions).toHaveLength(1);
    expect(fake.operationsOf(CloudRpc.OPEN_SHARED_PLAN)).toEqual(['rpc']);

    useRouteStore.setState({ waypoints: [{ nodeId: null, point: { lng: 127, lat: 37.5 } }] });
    await openFromLocation(false, true);

    expect(questions).toHaveLength(2);
    expect(fake.operationsOf(CloudRpc.OPEN_SHARED_PLAN)).toEqual(['rpc', 'rpc']);
  });

  it('경로가 비어 있으면 묻지 않고 연다', async () => {
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow()]);
    useRouteStore.setState({ waypoints: [] });

    const confirmReplace = vi.fn(() => false);

    await openPlanShareFromLocation({
      getCurrentUrl: () => `https://trail-studio.vercel.app/#share=${VIEW_TOKEN}`,
      replaceUrl: () => undefined,
      storage: null,
      isSignedIn: false,
      isInitial: false,
      confirmReplace,
    });

    expect(confirmReplace).not.toHaveBeenCalled();
    expect(usePlanShareStore.getState().current?.token).toBe(VIEW_TOKEN);
  });

  it('내용을 읽을 수 없는 서버 계획은 손상된 계획으로 모으고, 구독이 없어도 공유를 끌 수 있다', async () => {
    fake.setRows(CloudTable.PLANS, [
      { id: 'mine', data: createPlanFixture('mine'), updated_at: '2026-01-02T00:00:00.000Z' },
      { id: 'broken', data: { id: 'broken', name: '이름만' }, updated_at: '2026-01-03T00:00:00.000Z' },
      { id: 'bad id!', data: 'x', updated_at: '2026-01-04T00:00:00.000Z' },
    ]);
    fake.setRpcHandler(CloudRpc.SET_PLAN_SHARE, () => []);

    await refreshPlans();

    expect(usePlanStore.getState().plans.map((plan) => plan.id)).toEqual(['mine']);
    expect(usePlanStore.getState().corruptedIds).toEqual(['broken']);

    expect(await turnOffCorruptedPlanShare('broken')).toBe(true);
    expect(fake.calls.find((call) => call.table === CloudRpc.SET_PLAN_SHARE)?.payload).toEqual({
      p_plan_id: 'broken',
      p_view: false,
      p_edit: false,
      p_rotate_edit: false,
    });
    expect(useSubscriptionStore.getState().isDialogOpen).toBe(false);
    expect(showToast).toHaveBeenCalledWith('공유를 껐습니다.', ToastLevel.SUCCESS);
  });

  it('공유받은 목록을 불러오고, 비로그인이면 비운다', async () => {
    fake.setRpcHandler(CloudRpc.LIST_SHARED_PLANS, () => [
      {
        edit_token: EDIT_TOKEN,
        plan_name: '공유 계획',
        mountain_name: '북한산',
        updated_at: '2026-12-09T01:00:00Z',
      },
    ]);

    await refreshSharedPlans();

    expect(usePlanShareStore.getState().received).toEqual([
      {
        editToken: EDIT_TOKEN,
        planName: '공유 계획',
        mountainName: '북한산',
        updatedAt: '2026-12-09T01:00:00Z',
      },
    ]);

    setActiveCloudSession(null);
    await refreshSharedPlans();

    expect(usePlanShareStore.getState().received).toEqual([]);
  });
});

describe('계획 공유 — 링크 만들기·잠금 (F31)', () => {
  let fake: ReturnType<typeof createFakeGateway>;

  beforeEach(() => {
    fake = createFakeGateway();
    shareGateway.current = fake.gateway;
    resetUserData();
    useSubscriptionStore.getState().reset();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
    usePlanStore.getState().setPlans([createPlanFixture('mine')], LoadState.READY);
    vi.mocked(showToast).mockClear();
    fake.setRpcHandler(CloudRpc.GET_PLAN_SHARE, () => []);
    fake.setRpcHandler(CloudRpc.SET_PLAN_SHARE, (args) => [
      {
        view_token: args.p_view ? VIEW_TOKEN : null,
        edit_token: args.p_edit ? EDIT_TOKEN : null,
        editor_count: 0,
      },
    ]);
  });

  afterEach(() => {
    setActiveCloudSession(null);
    shareGateway.current = null;
  });

  it('저장하지 않은 계획은 창을 열지 않고 저장을 안내한다', async () => {
    await openPlanShareDialog(null, '새 계획');
    await openPlanShareDialog('other', '남의 계획');

    expect(usePlanShareStore.getState().dialogTarget).toBeNull();
    expect(showToast).toHaveBeenCalledWith(PLAN_SHARE_UNSAVED_MESSAGE, ToastLevel.WARNING);
    expect(fake.calls).toEqual([]);
  });

  it('비로그인이면 로그인 창을 연다', async () => {
    setActiveCloudSession(null);
    useAccountStore.setState({ status: AccountStatus.SIGNED_OUT, isLoginDialogOpen: false });

    await openPlanShareDialog('mine', '내 계획');

    expect(useAccountStore.getState().isLoginDialogOpen).toBe(true);
    expect(usePlanShareStore.getState().dialogTarget).toBeNull();
  });

  it('PLAN_SHARE가 잠겼으면 링크를 켜지 않고 구독 화면을 연다', async () => {
    await openPlanShareDialog('mine', '내 계획');

    expect(usePlanShareStore.getState().dialogStatus).toEqual({
      viewToken: null,
      editToken: null,
      editorCount: 0,
    });
    expect(await setPlanShareViewEnabled(true)).toBe(false);
    expect(await rotatePlanShareEditLink()).toBe(false);
    expect(fake.operationsOf(CloudRpc.SET_PLAN_SHARE)).toEqual([]);
    expect(useSubscriptionStore.getState().isDialogOpen).toBe(true);
  });

  it('잠겨 있어도 켜진 링크 끄기는 된다', async () => {
    fake.setRpcHandler(CloudRpc.GET_PLAN_SHARE, () => [
      { view_token: VIEW_TOKEN, edit_token: EDIT_TOKEN, editor_count: 2 },
    ]);
    await openPlanShareDialog('mine', '내 계획');

    expect(await setPlanShareEditEnabled(false)).toBe(true);
    expect(fake.calls.at(-1)?.payload).toEqual({
      p_plan_id: 'mine',
      p_view: true,
      p_edit: false,
      p_rotate_edit: false,
    });
    expect(usePlanShareStore.getState().dialogStatus?.editToken).toBeNull();
  });

  it('Plus면 켜기·새로 만들기를 서버에 요청한다', async () => {
    useSubscriptionStore.getState().setLoaded(null, Date.now(), true);
    await openPlanShareDialog('mine', '내 계획');

    expect(await setPlanShareViewEnabled(true)).toBe(true);
    expect(await setPlanShareEditEnabled(true)).toBe(true);
    expect(await rotatePlanShareEditLink()).toBe(true);
    expect(
      fake.calls.filter((call) => call.table === CloudRpc.SET_PLAN_SHARE).map((call) => call.payload),
    ).toEqual([
      { p_plan_id: 'mine', p_view: true, p_edit: false, p_rotate_edit: false },
      { p_plan_id: 'mine', p_view: true, p_edit: true, p_rotate_edit: false },
      { p_plan_id: 'mine', p_view: true, p_edit: true, p_rotate_edit: true },
    ]);
  });

  it('서버가 구독 필요로 거부하면 안내하고 구독 화면을 연다', async () => {
    useSubscriptionStore.getState().setLoaded(null, Date.now(), true);
    await openPlanShareDialog('mine', '내 계획');
    fake.failNext('rpc', CloudErrorKind.SUBSCRIPTION_REQUIRED);

    expect(await setPlanShareViewEnabled(true)).toBe(false);
    expect(showToast).toHaveBeenCalledWith('Trail Studio Plus 구독이 필요한 기능입니다.', ToastLevel.DANGER);
    expect(useSubscriptionStore.getState().isDialogOpen).toBe(true);
  });

  it('링크 복사: 쓸 수 없거나 실패하면 안내', async () => {
    const writes: string[] = [];

    expect(
      await copyPlanShareLink('https://x.example/#share=1', async (text) => {
        writes.push(text);
      }),
    ).toBe(true);
    expect(writes).toEqual(['https://x.example/#share=1']);
    expect(await copyPlanShareLink('u', null)).toBe(false);
    expect(
      await copyPlanShareLink('u', async () => {
        throw new Error('denied');
      }),
    ).toBe(false);
  });
});

describe('계획 공유 — 주소에서 링크 읽기·로그인 표지 (F31)', () => {
  it('#share=를 읽고 곧바로 주소에서 지운다', () => {
    const replaced: string[] = [];
    const launch = capturePlanShareLaunch({
      getCurrentUrl: () => `https://trail-studio.vercel.app/#share=${EDIT_TOKEN}`,
      replaceUrl: (url) => replaced.push(url),
      storage: null,
      isSignedIn: false,
    });

    expect(launch).toEqual({ shouldOpen: true, token: EDIT_TOKEN });
    expect(replaced).toEqual(['https://trail-studio.vercel.app/']);
  });

  it('형식이 틀린 토큰도 주소에서 지우고 열기(실패 안내)로 보낸다', () => {
    const replaced: string[] = [];

    expect(
      capturePlanShareLaunch({
        getCurrentUrl: () => 'https://trail-studio.vercel.app/#share=nope',
        replaceUrl: (url) => replaced.push(url),
        storage: null,
        isSignedIn: true,
      }),
    ).toEqual({ shouldOpen: true, token: null });
    expect(replaced).toEqual(['https://trail-studio.vercel.app/']);
  });

  it('주소에 없으면 로그인을 거쳐 돌아온 표지를 한 번만 꺼낸다 (로그인 안 했으면 버린다)', () => {
    const storage = createMemoryStorage();
    const replaced: string[] = [];
    const capture = (isSignedIn: boolean) =>
      capturePlanShareLaunch({
        getCurrentUrl: () => 'https://trail-studio.vercel.app/',
        replaceUrl: (url) => replaced.push(url),
        storage,
        isSignedIn,
        now: NOW + 60_000,
      });

    storage.setItem(PLAN_SHARE_PENDING_STORAGE_KEY, JSON.stringify({ token: EDIT_TOKEN, savedAt: NOW }));

    expect(capture(true)).toEqual({ shouldOpen: true, token: EDIT_TOKEN });
    expect(capture(true)).toEqual({ shouldOpen: false, token: null });

    storage.setItem(PLAN_SHARE_PENDING_STORAGE_KEY, JSON.stringify({ token: EDIT_TOKEN, savedAt: NOW }));

    expect(capture(false)).toEqual({ shouldOpen: false, token: null });
    expect(storage.items.size).toBe(0);
    expect(replaced).toEqual([]);
    expect(takePendingPlanShareToken(null, true)).toBeNull();
  });

  it('10분이 지났거나 형식이 틀린 표지는 버린다 (토큰만 있던 옛 형식 포함)', () => {
    const storage = createMemoryStorage();

    storage.setItem(PLAN_SHARE_PENDING_STORAGE_KEY, JSON.stringify({ token: EDIT_TOKEN, savedAt: NOW }));

    expect(takePendingPlanShareToken(storage, true, NOW + 600_000)).toBe(EDIT_TOKEN);

    storage.setItem(PLAN_SHARE_PENDING_STORAGE_KEY, JSON.stringify({ token: EDIT_TOKEN, savedAt: NOW }));

    expect(takePendingPlanShareToken(storage, true, NOW + 600_001)).toBeNull();
    expect(storage.items.size).toBe(0);

    storage.setItem(PLAN_SHARE_PENDING_STORAGE_KEY, EDIT_TOKEN);

    expect(takePendingPlanShareToken(storage, true, NOW)).toBeNull();

    storage.setItem(PLAN_SHARE_PENDING_STORAGE_KEY, JSON.stringify({ token: 'nope', savedAt: NOW }));

    expect(takePendingPlanShareToken(storage, true, NOW)).toBeNull();
  });

  it('배너의 로그인: 비로그인 수정 링크면 표지를 남기고 로그인 창을 연다', async () => {
    const storage = createMemoryStorage();

    setActiveCloudSession(null);
    useAccountStore.setState({ status: AccountStatus.SIGNED_OUT, isLoginDialogOpen: false });
    usePlanShareStore.getState().setCurrent(shareOf({ role: PlanShareRole.VIEW, needsLogin: true }));

    requestPlanShareEditLogin(storage, NOW);
    await flushPromises();

    expect(storage.items.get(PLAN_SHARE_PENDING_STORAGE_KEY)).toBe(
      JSON.stringify({ token: EDIT_TOKEN, savedAt: NOW }),
    );
    expect(useAccountStore.getState().isLoginDialogOpen).toBe(true);
    expect(useAccountStore.getState().loginReason).toBe('로그인하면 이 공유 계획을 수정할 수 있습니다.');
  });
});
