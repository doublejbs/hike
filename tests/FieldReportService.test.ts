import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { FieldReportKind } from '@shared/report/FieldReportKind';
import {
  FIELD_REPORT_CREATED_MESSAGE,
  FIELD_REPORT_LIMIT_MESSAGE,
  FIELD_REPORT_OFFLINE_MESSAGE,
} from '@shared/report/FieldReportMessage';
import { CloudRpc } from '@renderer/cloud/CloudRpc';
import { createCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { FieldReportRepository } from '@renderer/cloud/FieldReportRepository';
import { notifyGuestSignIn } from '@renderer/cloud/GuestSignIn';
import { FIELD_REPORT_LOGIN_REASON } from '@renderer/cloud/LoginReason';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { FieldReportComposeStep } from '@renderer/model/FieldReportComposeStep';
import { LoadState } from '@renderer/model/LoadState';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import type { FieldReportService, FieldReportViewport } from '@renderer/service/FieldReportService';
import {
  FIELD_REPORT_DEBOUNCE_MS,
  FIELD_REPORT_REFETCH_MS,
  createFieldReportService,
} from '@renderer/service/FieldReportService';
import { LayerId } from '@renderer/model/LayerId';
import { useAccountStore } from '@renderer/state/AccountStore';
import { hasOpenFieldReportLayer, useFieldReportStore } from '@renderer/state/FieldReportStore';
import { useLayerStore } from '@renderer/state/LayerStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';
import { createFakeGateway, flushPromises } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));

const VIEW_A: FieldReportViewport = {
  bounds: { minLat: 37.61, minLng: 126.93, maxLat: 37.7, maxLng: 127.04 },
  zoom: 12,
};
const VIEW_B: FieldReportViewport = {
  bounds: { minLat: 35.11, minLng: 129.01, maxLat: 35.19, maxLng: 129.11 },
  zoom: 12,
};

const createRow = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  kind: 'HAZARD',
  lat: 37.65,
  lng: 127,
  elevation_m: 400,
  note: `제보 ${id}`,
  created_at: '2026-12-08T01:00:00Z',
  expires_at: '2027-01-07T01:00:00Z',
  is_mine: false,
  ...overrides,
});

const resetStores = () => {
  useFieldReportStore.setState({
    reports: [],
    loadState: LoadState.IDLE,
    selectedId: null,
    step: FieldReportComposeStep.NONE,
    draft: { point: null, elevation: null, kind: null, note: '' },
    draftError: null,
    isSubmitting: false,
    deletingIds: [],
  });
  useAccountStore.setState({
    status: AccountStatus.SIGNED_OUT,
    user: null,
    isLoginDialogOpen: false,
    loginReason: null,
    hasCheckedSession: true,
  });
  useSelectionStore.getState().select(null);
  useLayerStore.getState().resetLayers();
};

/** 서비스를 만들고 rpc 응답을 경계 상자별로 정할 수 있게 한다 */
const setup = () => {
  const fake = createFakeGateway();
  const repository = new FieldReportRepository(fake.gateway);
  const sampleElevation = vi.fn(async () => 321.5);
  let isOnline = true;
  const service: FieldReportService = createFieldReportService({
    getRepository: async () => repository,
    sampleElevation,
    isOnline: () => isOnline,
  });
  const rpcCalls = () => fake.calls.filter((call) => call.operation === 'rpc');

  fake.setInsertDefaults(CloudTable.FIELD_REPORTS, () => ({
    id: 'new-report',
    user_id: 'user-a',
    created_at: '2026-12-08T03:00:00Z',
    expires_at: '2027-01-07T03:00:00Z',
  }));

  return {
    fake,
    service,
    sampleElevation,
    rpcCalls,
    setOnline: (value: boolean) => {
      isOnline = value;
    },
  };
};

const signIn = (gateway: ReturnType<typeof createFakeGateway>['gateway']) => {
  const session = createCloudSession('user-a', gateway);

  setActiveCloudSession(session);
  useAccountStore.setState({ status: AccountStatus.SIGNED_IN });

  return session;
};

/** 디바운스를 지나 조회가 끝날 때까지 */
const runDebounce = async () => {
  await vi.advanceTimersByTimeAsync(FIELD_REPORT_DEBOUNCE_MS);
  await flushPromises();
};

/** 작성 창을 열고 종류·메모를 채운다 */
const fillDraft = (service: FieldReportService) => {
  service.startPicking();
  service.pickLocation({ lng: 127.01, lat: 37.66 });
  useFieldReportStore.getState().setDraftKind(FieldReportKind.CLOSURE);
  useFieldReportStore.getState().setDraftNote('  출입 통제 중  ');
};

describe('FieldReportService — 불러오기', () => {
  let context: ReturnType<typeof setup>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T04:00:00Z'));
    resetStores();
    setActiveCloudSession(null);
    vi.mocked(showToast).mockClear();
    context = setup();
  });

  afterEach(() => {
    context.service.dispose();
    setActiveCloudSession(null);
    vi.useRealTimers();
  });

  it('지도 이동이 멈춘 뒤 0.8초 디바운스로 마지막 화면만 조회한다', async () => {
    const { service, fake, rpcCalls } = context;

    fake.setRpcHandler(CloudRpc.LIST_FIELD_REPORTS, () => [createRow('a')]);
    service.updateViewport(VIEW_B);
    service.updateViewport(VIEW_A);
    await vi.advanceTimersByTimeAsync(FIELD_REPORT_DEBOUNCE_MS - 1);

    expect(rpcCalls()).toHaveLength(0);

    await runDebounce();

    expect(rpcCalls()).toHaveLength(1);
    expect(rpcCalls()[0]?.payload).toEqual({ min_lat: 37.6, min_lng: 126.9, max_lat: 37.7, max_lng: 127.05 });
    expect(useFieldReportStore.getState().reports.map((report) => report.id)).toEqual(['a']);
    expect(useFieldReportStore.getState().loadState).toBe(LoadState.READY);
  });

  it('같은 상자는 30초 안에 다시 조회하지 않고, 지나면 다시 조회한다', async () => {
    const { service, rpcCalls } = context;

    service.updateViewport(VIEW_A);
    await runDebounce();
    service.updateViewport({ ...VIEW_A, bounds: { ...VIEW_A.bounds, minLat: 37.62 } });
    await runDebounce();

    expect(rpcCalls()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(FIELD_REPORT_REFETCH_MS);
    service.updateViewport(VIEW_A);
    await runDebounce();

    expect(rpcCalls()).toHaveLength(2);
  });

  it('줌 9 미만이면 조회하지 않고 목록을 비운다', async () => {
    const { service, rpcCalls } = context;

    useFieldReportStore.getState().setReports([], LoadState.READY);
    useFieldReportStore.getState().addReport({
      id: 'old',
      kind: FieldReportKind.OTHER,
      point: { lat: 37, lng: 127 },
      elevation: null,
      note: '이전',
      createdAtMs: 0,
      expiresAtMs: 1,
      isMine: false,
    });
    service.updateViewport({ ...VIEW_A, zoom: 8.9 });
    await runDebounce();

    expect(rpcCalls()).toHaveLength(0);
    expect(useFieldReportStore.getState().reports).toEqual([]);
    expect(useFieldReportStore.getState().loadState).toBe(LoadState.IDLE);
  });

  it('늦게 온 응답(더 새 조회가 있음)은 버린다', async () => {
    const { service, fake } = context;

    fake.setRpcHandler(CloudRpc.LIST_FIELD_REPORTS, (args) => [createRow(args.min_lat === 37.6 ? 'seoul' : 'busan')]);

    const held = fake.holdNext('rpc');

    service.updateViewport(VIEW_A);
    await runDebounce();
    service.updateViewport(VIEW_B);
    await runDebounce();

    expect(useFieldReportStore.getState().reports.map((report) => report.id)).toEqual(['busan']);

    held.release();
    await flushPromises();

    expect(useFieldReportStore.getState().reports.map((report) => report.id)).toEqual(['busan']);
  });

  it('레이어를 끄면(cancelViewport) 예약한 조회를 취소한다', async () => {
    const { service, rpcCalls } = context;

    service.updateViewport(VIEW_A);
    service.cancelViewport();
    await runDebounce();

    expect(rpcCalls()).toHaveLength(0);
  });

  it('조회 실패는 한 번만 알리고, 다음 이동에서 같은 상자도 다시 조회한다', async () => {
    const { service, fake, rpcCalls } = context;

    fake.failNext('rpc', CloudErrorKind.NETWORK);
    service.updateViewport(VIEW_A);
    await runDebounce();

    expect(useFieldReportStore.getState().loadState).toBe(LoadState.ERROR);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(vi.mocked(showToast).mock.calls[0]?.[1]).toBe(ToastLevel.WARNING);

    fake.failNext('rpc', CloudErrorKind.NETWORK);
    service.updateViewport(VIEW_A);
    await runDebounce();

    expect(rpcCalls()).toHaveLength(2);
    expect(showToast).toHaveBeenCalledTimes(1);

    // 한 번 성공하면 다음 실패는 다시 알린다
    service.updateViewport(VIEW_B);
    await runDebounce();

    expect(useFieldReportStore.getState().loadState).toBe(LoadState.READY);

    fake.failNext('rpc', CloudErrorKind.NETWORK);
    service.updateViewport(VIEW_A);
    await runDebounce();

    expect(showToast).toHaveBeenCalledTimes(2);
  });

  it('비로그인이면 서버가 is_mine을 줘도 내 제보로 보지 않는다', async () => {
    const { service, fake } = context;

    fake.setRpcHandler(CloudRpc.LIST_FIELD_REPORTS, () => [createRow('a', { is_mine: true })]);
    service.updateViewport(VIEW_A);
    await runDebounce();

    expect(useFieldReportStore.getState().reports[0]?.isMine).toBe(false);
  });

  it('로그아웃(사용자 데이터 초기화)하면 내 제보 표시를 지우고 같은 화면을 다시 조회한다', async () => {
    const { service, fake, rpcCalls } = context;

    signIn(fake.gateway);
    fake.setRpcHandler(CloudRpc.LIST_FIELD_REPORTS, () => [createRow('a', { is_mine: true })]);
    service.updateViewport(VIEW_A);
    await runDebounce();

    expect(useFieldReportStore.getState().reports[0]?.isMine).toBe(true);

    setActiveCloudSession(null);
    useAccountStore.setState({ status: AccountStatus.SIGNED_OUT });
    resetUserData();

    expect(useFieldReportStore.getState().reports[0]?.isMine).toBe(false);

    await runDebounce();

    expect(rpcCalls()).toHaveLength(2);
    expect(useFieldReportStore.getState().reports[0]?.isMine).toBe(false);
  });

  it('조회 중에 계정이 바뀌면 그 응답을 버린다 (이전 계정의 is_mine이 남지 않게)', async () => {
    const { service, fake } = context;

    signIn(fake.gateway);
    fake.setRpcHandler(CloudRpc.LIST_FIELD_REPORTS, () => [createRow('a', { is_mine: true })]);

    const held = fake.holdNext('rpc');

    service.updateViewport(VIEW_A);
    await runDebounce();
    setActiveCloudSession(null);
    held.release();
    await flushPromises();

    expect(useFieldReportStore.getState().reports).toEqual([]);
  });

  it('비로그인 → 로그인 알림이 오면 같은 화면을 다시 조회한다 (is_mine 반영)', async () => {
    const { service, fake, rpcCalls } = context;

    service.updateViewport(VIEW_A);
    await runDebounce();
    signIn(fake.gateway);
    notifyGuestSignIn();
    await runDebounce();

    expect(rpcCalls()).toHaveLength(2);
  });
});

describe('FieldReportService — 제보하기·삭제', () => {
  let context: ReturnType<typeof setup>;

  beforeEach(() => {
    vi.useFakeTimers();
    resetStores();
    setActiveCloudSession(null);
    vi.mocked(showToast).mockClear();
    context = setup();
  });

  afterEach(() => {
    context.service.dispose();
    setActiveCloudSession(null);
    vi.useRealTimers();
  });

  it('비로그인으로 제보하면 "제보하려면 로그인해 주세요." 로그인 창을 열고 제보 모드에 들어가지 않는다', () => {
    context.service.startPicking();

    expect(useAccountStore.getState().isLoginDialogOpen).toBe(true);
    expect(useAccountStore.getState().loginReason).toBe(FIELD_REPORT_LOGIN_REASON);
    expect(FIELD_REPORT_LOGIN_REASON).toBe('제보하려면 로그인해 주세요.');
    expect(useFieldReportStore.getState().step).toBe(FieldReportComposeStep.NONE);
  });

  it('오프라인이면 "연결되면 다시 시도해 주세요." 안내만 한다', () => {
    signIn(context.fake.gateway);
    context.setOnline(false);

    expect(context.service.requestReport()).toBe(false);
    expect(showToast).toHaveBeenCalledWith(FIELD_REPORT_OFFLINE_MESSAGE, ToastLevel.WARNING);
    expect(useFieldReportStore.getState().step).toBe(FieldReportComposeStep.NONE);
  });

  it('위치를 고르면 작성 창이 열리고 DEM 고도를 채운다', async () => {
    signIn(context.fake.gateway);
    context.service.startPicking();

    expect(useFieldReportStore.getState().step).toBe(FieldReportComposeStep.PICKING);

    context.service.pickLocation({ lng: 127.01, lat: 37.66 });
    await flushPromises();

    expect(useFieldReportStore.getState().step).toBe(FieldReportComposeStep.EDITING);
    expect(useFieldReportStore.getState().draft.point).toEqual({ lng: 127.01, lat: 37.66 });
    expect(useFieldReportStore.getState().draft.elevation).toBe(321.5);
  });

  it('성공하면 목록 맨 앞에 넣고 작성 창을 닫은 뒤 토스트 (insert에 user_id·시각 없음)', async () => {
    const { service, fake } = context;

    signIn(fake.gateway);
    service.updateViewport(VIEW_A);
    fillDraft(service);
    await flushPromises();
    await service.submitDraft();

    const insert = fake.calls.find((call) => call.operation === 'insert');

    expect(insert?.payload.row).toEqual({
      kind: 'CLOSURE',
      lat: 37.66,
      lng: 127.01,
      elevation_m: 321.5,
      note: '출입 통제 중',
    });

    const state = useFieldReportStore.getState();

    expect(state.reports[0]).toMatchObject({ id: 'new-report', isMine: true, note: '출입 통제 중' });
    expect(state.step).toBe(FieldReportComposeStep.NONE);
    expect(state.isSubmitting).toBe(false);
    expect(showToast).toHaveBeenCalledWith(FIELD_REPORT_CREATED_MESSAGE, ToastLevel.SUCCESS);
    expect(FIELD_REPORT_CREATED_MESSAGE).toBe('제보했습니다. 30일 동안 표시됩니다.');
  });

  it('지금 화면의 조회 상자 밖(또는 화면 정보 없음)이면 목록에 넣지 않는다 — 다음 조회에서 받는다', async () => {
    const { service, fake } = context;

    signIn(fake.gateway);
    service.updateViewport(VIEW_B);
    fillDraft(service);
    await flushPromises();
    await service.submitDraft();

    expect(useFieldReportStore.getState().reports).toEqual([]);
    expect(showToast).toHaveBeenCalledWith(FIELD_REPORT_CREATED_MESSAGE, ToastLevel.SUCCESS);
  });

  it('submitDraft는 제보가 만들어졌을 때만 true (레이어 설정은 건드리지 않는다 — 켜기는 데스크탑 화면이 한다)', async () => {
    const { service, fake } = context;

    signIn(fake.gateway);
    useLayerStore.getState().toggleLayer(LayerId.FIELD_REPORTS);
    fillDraft(service);
    await flushPromises();
    fake.failNext('insert', CloudErrorKind.NETWORK);

    expect(await service.submitDraft()).toBe(false);
    expect(await service.submitDraft()).toBe(true);
    expect(await service.submitDraft()).toBe(false);
    expect(useLayerStore.getState().visibility[LayerId.FIELD_REPORTS]).toBe(false);
  });

  it('제보 전에 보낸 조회가 늦게 와도 목록을 덮지 않고, 같은 화면을 다시 조회한다', async () => {
    const { service, fake, rpcCalls } = context;
    let rpcCount = 0;

    signIn(fake.gateway);
    fake.setRpcHandler(CloudRpc.LIST_FIELD_REPORTS, () => {
      rpcCount += 1;

      return rpcCount === 1 ? [createRow('stale')] : [createRow('new-report', { is_mine: true }), createRow('stale')];
    });

    const held = fake.holdNext('rpc');

    service.updateViewport(VIEW_A);
    await runDebounce();

    expect(useFieldReportStore.getState().loadState).toBe(LoadState.LOADING);

    fillDraft(service);
    await flushPromises();
    await service.submitDraft();

    expect(useFieldReportStore.getState().reports.map((report) => report.id)).toEqual(['new-report']);

    held.release();
    await flushPromises();

    expect(useFieldReportStore.getState().reports.map((report) => report.id)).toEqual(['new-report']);

    await runDebounce();

    expect(rpcCalls()).toHaveLength(2);
    expect(useFieldReportStore.getState().reports.map((report) => report.id)).toEqual(['new-report', 'stale']);
  });

  it('삭제 전에 보낸 조회가 늦게 와도 지운 제보를 되살리지 않는다', async () => {
    const { service, fake } = context;
    let rpcCount = 0;

    signIn(fake.gateway);
    fake.setRpcHandler(CloudRpc.LIST_FIELD_REPORTS, () => {
      rpcCount += 1;

      return rpcCount <= 2 ? [createRow('mine', { is_mine: true })] : [];
    });
    service.updateViewport(VIEW_A);
    await runDebounce();

    const held = fake.holdNext('rpc');

    service.updateViewport(VIEW_B);
    await runDebounce();
    await service.deleteReport('mine');
    held.release();
    await flushPromises();

    expect(useFieldReportStore.getState().reports).toEqual([]);
  });

  it('제출 중 다시 눌러도 한 번만 보낸다 (버튼 잠금)', async () => {
    const { service, fake } = context;

    signIn(fake.gateway);
    fillDraft(service);

    const held = fake.holdNext('insert');
    const first = service.submitDraft();

    await flushPromises();

    expect(useFieldReportStore.getState().isSubmitting).toBe(true);

    await service.submitDraft();
    held.release();
    await first;

    expect(fake.calls.filter((call) => call.operation === 'insert')).toHaveLength(1);
  });

  it('검증 실패는 보내지 않고 안내한다', async () => {
    const { service, fake } = context;

    signIn(fake.gateway);
    service.startPicking();
    service.pickLocation({ lng: 127, lat: 37 });
    useFieldReportStore.getState().setDraftNote('메모만');
    await service.submitDraft();

    expect(fake.calls.some((call) => call.operation === 'insert')).toBe(false);
    expect(useFieldReportStore.getState().draftError).toBe('제보 종류를 골라 주세요.');
  });

  it('한도 초과면 초안을 유지하고 하루 제보 한도 안내', async () => {
    const { service, fake } = context;

    signIn(fake.gateway);
    fillDraft(service);
    fake.failNext('insert', CloudErrorKind.LIMIT_EXCEEDED);
    await service.submitDraft();

    const state = useFieldReportStore.getState();

    expect(state.step).toBe(FieldReportComposeStep.EDITING);
    expect(state.draft.note).toBe('  출입 통제 중  ');
    expect(state.draft.kind).toBe(FieldReportKind.CLOSURE);
    expect(state.draftError).toBe(FIELD_REPORT_LIMIT_MESSAGE);
    expect(state.isSubmitting).toBe(false);
    expect(state.reports).toEqual([]);
  });

  it('제출할 때 오프라인이면 초안을 유지하고 안내한다', async () => {
    const { service, fake } = context;

    signIn(fake.gateway);
    fillDraft(service);
    context.setOnline(false);
    await service.submitDraft();

    expect(fake.calls.some((call) => call.operation === 'insert')).toBe(false);
    expect(useFieldReportStore.getState().draftError).toBe(FIELD_REPORT_OFFLINE_MESSAGE);
    expect(useFieldReportStore.getState().step).toBe(FieldReportComposeStep.EDITING);
  });

  it('내 제보를 지우면 목록·선택에서 뺀다. 남의 제보는 지우지 않는다', async () => {
    const { service, fake } = context;

    signIn(fake.gateway);
    fake.setRpcHandler(CloudRpc.LIST_FIELD_REPORTS, () => [
      createRow('mine', { is_mine: true }),
      createRow('other', { is_mine: false }),
    ]);
    service.updateViewport(VIEW_A);
    await runDebounce();
    useSelectionStore.getState().select({ type: ObjectType.FIELD_REPORT, id: 'mine' });
    useFieldReportStore.getState().selectReport('mine');

    await service.deleteReport('other');

    expect(fake.calls.some((call) => call.operation === 'delete')).toBe(false);

    await service.deleteReport('mine');

    expect(fake.calls.find((call) => call.operation === 'delete')?.payload).toEqual({ column: 'id', values: ['mine'] });
    expect(useFieldReportStore.getState().reports.map((report) => report.id)).toEqual(['other']);
    expect(useFieldReportStore.getState().selectedId).toBeNull();
    expect(useSelectionStore.getState().selected).toBeNull();
  });

  it('삭제가 실패하면 목록을 그대로 두고 안내한다', async () => {
    const { service, fake } = context;

    signIn(fake.gateway);
    fake.setRpcHandler(CloudRpc.LIST_FIELD_REPORTS, () => [createRow('mine', { is_mine: true })]);
    service.updateViewport(VIEW_A);
    await runDebounce();
    fake.failNext('delete', CloudErrorKind.NETWORK);
    await service.deleteReport('mine');

    expect(useFieldReportStore.getState().reports).toHaveLength(1);
    expect(useFieldReportStore.getState().deletingIds).toEqual([]);
    expect(vi.mocked(showToast).mock.calls.at(-1)?.[1]).toBe(ToastLevel.DANGER);
  });

  it('로그아웃하면 작성 중이던 제보를 닫는다', () => {
    signIn(context.fake.gateway);
    fillDraft(context.service);
    setActiveCloudSession(null);
    resetUserData();

    expect(useFieldReportStore.getState().step).toBe(FieldReportComposeStep.NONE);
  });
});

describe('FieldReportStore.closeTopLayer (모바일 뒤로 버튼)', () => {
  beforeEach(() => {
    resetStores();
  });

  it('십자선 → 작성 시트 → 닫힘, 위치 없이 십자선이면 바로 닫힘, 그다음 제보 시트', () => {
    const store = useFieldReportStore.getState();

    store.openEditing({ lng: 127, lat: 37 });
    store.setDraftNote('메모');
    store.startPicking();

    expect(hasOpenFieldReportLayer(useFieldReportStore.getState())).toBe(true);

    useFieldReportStore.getState().closeTopLayer();

    expect(useFieldReportStore.getState().step).toBe(FieldReportComposeStep.EDITING);
    expect(useFieldReportStore.getState().draft.note).toBe('메모');

    useFieldReportStore.getState().closeTopLayer();

    expect(useFieldReportStore.getState().step).toBe(FieldReportComposeStep.NONE);
    expect(hasOpenFieldReportLayer(useFieldReportStore.getState())).toBe(false);

    useFieldReportStore.getState().startPicking();
    useFieldReportStore.getState().closeTopLayer();

    expect(useFieldReportStore.getState().step).toBe(FieldReportComposeStep.NONE);

    useFieldReportStore.getState().selectReport('r-1');
    useFieldReportStore.getState().closeTopLayer();

    expect(useFieldReportStore.getState().selectedId).toBeNull();
  });

  it('제출 중이면 작성 시트를 닫지 않는다', () => {
    useFieldReportStore.getState().openEditing({ lng: 127, lat: 37 });
    useFieldReportStore.getState().setSubmitting(true);
    useFieldReportStore.getState().closeTopLayer();

    expect(useFieldReportStore.getState().step).toBe(FieldReportComposeStep.EDITING);
  });
});
