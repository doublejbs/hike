import { describe, expect, it } from 'vitest';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import {
  SHARE_FORBIDDEN_MESSAGE,
  SUBSCRIPTION_REQUIRED_MESSAGE,
  classifyCloudError,
  toCloudErrorMessage,
} from '@shared/cloud/CloudErrorMessage';
import {
  EMPTY_PLAN_SHARE_STATUS,
  PLAN_SHARE_EDITOR_LIMIT,
  decodeOpenedSharedPlan,
  decodePlanShareStatus,
  decodeSharedPlanEntries,
  decodeSharedPlanSavedAt,
  readSharedPlanData,
} from '@shared/share/PlanShareCodec';
import { PlanShareRole } from '@shared/share/PlanShareRole';
import { CloudRequestError, toCloudRequestError } from '@renderer/cloud/CloudRequestError';
import { CloudRpc } from '@renderer/cloud/CloudRpc';
import { PlanShareRepository } from '@renderer/cloud/PlanShareRepository';
import { createFakeGateway, createPlanFixture } from './CloudFakes';

const VIEW_TOKEN = '1'.repeat(64);
const EDIT_TOKEN = 'e'.repeat(64);
const PLAN = createPlanFixture('plan-a');

const openRow = (overrides: Record<string, unknown> = {}) => ({
  data: PLAN,
  updated_at: '2026-12-09T01:00:00+00:00',
  role: 'edit',
  needs_login: false,
  is_editor_full: false,
  is_owner: false,
  can_join: false,
  ...overrides,
});

describe('PlanShareCodec — rpc 응답 검증 (F31)', () => {
  it('공유 상태: 빈 결과는 공유 없음, 토큰은 null 또는 64자 hex, 편집자 수는 0 이상 정수', () => {
    expect(decodePlanShareStatus([])).toEqual(EMPTY_PLAN_SHARE_STATUS);
    expect(EMPTY_PLAN_SHARE_STATUS).toEqual({ viewToken: null, editToken: null, editorCount: 0 });
    expect(decodePlanShareStatus([{ view_token: VIEW_TOKEN, edit_token: null, editor_count: 0 }])).toEqual({
      viewToken: VIEW_TOKEN,
      editToken: null,
      editorCount: 0,
    });
    expect(decodePlanShareStatus([{ view_token: null, edit_token: EDIT_TOKEN, editor_count: 3 }])).toEqual({
      viewToken: null,
      editToken: EDIT_TOKEN,
      editorCount: 3,
    });
  });

  it('공유 상태: 잘못된 형태는 거부한다', () => {
    expect(decodePlanShareStatus(null)).toBeNull();
    expect(decodePlanShareStatus({ view_token: VIEW_TOKEN })).toBeNull();
    expect(decodePlanShareStatus(['x'])).toBeNull();
    expect(decodePlanShareStatus([{ view_token: 'short', edit_token: null, editor_count: 0 }])).toBeNull();
    expect(decodePlanShareStatus([{ view_token: null, edit_token: null, editor_count: -1 }])).toBeNull();
    expect(decodePlanShareStatus([{ view_token: null, edit_token: null, editor_count: 1.5 }])).toBeNull();
    expect(decodePlanShareStatus([{ view_token: null, edit_token: null, editor_count: '2' }])).toBeNull();
    expect(decodePlanShareStatus([{ edit_token: null, editor_count: 0 }])).toBeNull();
  });

  it('열기: 권한·상태를 읽고, 계획 data는 validateRoutePlan으로 검증·정규화한다(모르는 필드는 버린다)', () => {
    const opened = decodeOpenedSharedPlan([
      openRow({ data: { ...PLAN, ownerEmail: 'x@example.com', extra: 1 } }),
    ]);

    expect(opened).toEqual({
      plan: PLAN,
      updatedAt: '2026-12-09T01:00:00+00:00',
      role: PlanShareRole.EDIT,
      needsLogin: false,
      isEditorFull: false,
      isOwner: false,
      canJoin: false,
    });
    expect(decodeOpenedSharedPlan([openRow({ role: 'view', can_join: true })])?.canJoin).toBe(true);
    expect(opened?.plan).not.toHaveProperty('ownerEmail');
    expect(PlanShareRole.VIEW).toBe('view');
    expect(PlanShareRole.EDIT).toBe('edit');
  });

  it('열기: 없는 링크(빈 결과)·잘못된 형태·검증을 통과하지 못한 계획은 null', () => {
    expect(decodeOpenedSharedPlan([])).toBeNull();
    expect(decodeOpenedSharedPlan(null)).toBeNull();
    expect(decodeOpenedSharedPlan([openRow({ role: 'owner' })])).toBeNull();
    expect(decodeOpenedSharedPlan([openRow({ needs_login: 'false' })])).toBeNull();
    expect(decodeOpenedSharedPlan([openRow({ can_join: undefined })])).toBeNull();
    expect(decodeOpenedSharedPlan([openRow({ updated_at: 'yesterday' })])).toBeNull();
    expect(decodeOpenedSharedPlan([openRow({ data: { ...PLAN, path: 'x' } })])).toBeNull();
    expect(decodeOpenedSharedPlan([openRow({ data: { ...PLAN, id: '../../etc' } })])).toBeNull();
    expect(decodeOpenedSharedPlan([openRow({ data: 'plan' })])).toBeNull();
    expect(readSharedPlanData({ ...PLAN, mountain: null })).toBeNull();
  });

  it('공유받은 목록(요약): 깨진 행·같은 토큰은 버리고, 이름이 없으면 null, 배열이 아니면 null', () => {
    const rows = [
      {
        edit_token: EDIT_TOKEN,
        plan_name: '계획',
        mountain_name: '북한산',
        updated_at: '2026-12-09T01:00:00Z',
      },
      {
        edit_token: EDIT_TOKEN,
        plan_name: '다른',
        mountain_name: '도봉산',
        updated_at: '2026-12-09T02:00:00Z',
      },
      { edit_token: 'bad', plan_name: '계획', mountain_name: null, updated_at: '2026-12-09T01:00:00Z' },
      { edit_token: VIEW_TOKEN, plan_name: 3, mountain_name: null, updated_at: '2026-12-09T01:00:00Z' },
      {
        edit_token: '2'.repeat(64),
        plan_name: null,
        mountain_name: null,
        updated_at: '2026-12-09T01:00:00Z',
      },
      { edit_token: '3'.repeat(64), plan_name: 'x'.repeat(250), updated_at: '2026-12-09T01:00:00Z' },
      'row',
    ];

    expect(decodeSharedPlanEntries(rows)).toEqual([
      { editToken: EDIT_TOKEN, planName: '계획', mountainName: '북한산', updatedAt: '2026-12-09T01:00:00Z' },
      { editToken: '2'.repeat(64), planName: null, mountainName: null, updatedAt: '2026-12-09T01:00:00Z' },
    ]);
    expect(
      decodeSharedPlanEntries([
        {
          edit_token: EDIT_TOKEN,
          plan_name: 'x'.repeat(250),
          mountain_name: null,
          updated_at: '2026-12-09T01:00:00Z',
        },
      ])?.[0]?.planName,
    ).toHaveLength(200);
    expect(rows[0]).not.toHaveProperty('data');
    expect(decodeSharedPlanEntries({})).toBeNull();
    expect(decodeSharedPlanSavedAt('2026-12-09T03:00:00.123+00:00')).toBe('2026-12-09T03:00:00.123+00:00');
    expect(decodeSharedPlanSavedAt(null)).toBeNull();
    expect(decodeSharedPlanSavedAt('later')).toBeNull();
    expect(PLAN_SHARE_EDITOR_LIMIT).toBe(20);
  });
});

describe('PlanShareRepository — rpc 호출 (F31)', () => {
  it('함수 이름과 인자 (snake_case)', async () => {
    const fake = createFakeGateway();
    const repository = new PlanShareRepository(fake.gateway);

    fake.setRpcHandler(CloudRpc.GET_PLAN_SHARE, () => []);
    fake.setRpcHandler(CloudRpc.SET_PLAN_SHARE, () => [
      { view_token: VIEW_TOKEN, edit_token: null, editor_count: 0 },
    ]);
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => [openRow()]);
    fake.setRpcHandler(CloudRpc.SAVE_SHARED_PLAN, () => '2026-12-09T03:00:00+00:00');
    fake.setRpcHandler(CloudRpc.LIST_SHARED_PLANS, () => []);

    expect(await repository.getStatus('plan-a')).toEqual(EMPTY_PLAN_SHARE_STATUS);
    expect(
      await repository.setStatus('plan-a', {
        isViewEnabled: true,
        isEditEnabled: false,
        shouldRotateEdit: false,
      }),
    ).toEqual({ viewToken: VIEW_TOKEN, editToken: null, editorCount: 0 });
    expect((await repository.open(EDIT_TOKEN))?.role).toBe(PlanShareRole.EDIT);
    expect((await repository.open(EDIT_TOKEN, true))?.role).toBe(PlanShareRole.EDIT);
    expect(await repository.save(EDIT_TOKEN, PLAN)).toBe('2026-12-09T03:00:00+00:00');
    expect(await repository.listShared()).toEqual([]);
    await repository.leave(EDIT_TOKEN);

    expect(fake.calls).toEqual([
      { operation: 'rpc', table: 'ridgeline_get_plan_share', payload: { p_plan_id: 'plan-a' } },
      {
        operation: 'rpc',
        table: 'ridgeline_set_plan_share',
        payload: { p_plan_id: 'plan-a', p_view: true, p_edit: false, p_rotate_edit: false },
      },
      {
        operation: 'rpc',
        table: 'ridgeline_open_shared_plan',
        payload: { p_token: EDIT_TOKEN, p_join: false },
      },
      {
        operation: 'rpc',
        table: 'ridgeline_open_shared_plan',
        payload: { p_token: EDIT_TOKEN, p_join: true },
      },
      {
        operation: 'rpc',
        table: 'ridgeline_save_shared_plan',
        payload: { p_token: EDIT_TOKEN, p_data: PLAN },
      },
      { operation: 'rpc', table: 'ridgeline_list_shared_plans', payload: {} },
      { operation: 'rpc', table: 'ridgeline_leave_shared_plan', payload: { p_token: EDIT_TOKEN } },
    ]);
  });

  it('형식이 깨진 응답은 UNKNOWN 오류, 열기의 빈 결과는 null', async () => {
    const fake = createFakeGateway();
    const repository = new PlanShareRepository(fake.gateway);

    fake.setRpcHandler(CloudRpc.GET_PLAN_SHARE, () => ({ view_token: VIEW_TOKEN }));
    fake.setRpcHandler(CloudRpc.SAVE_SHARED_PLAN, () => 42);
    fake.setRpcHandler(CloudRpc.LIST_SHARED_PLANS, () => 'rows');
    fake.setRpcHandler(CloudRpc.OPEN_SHARED_PLAN, () => []);

    await expect(repository.getStatus('plan-a')).rejects.toMatchObject({ kind: CloudErrorKind.UNKNOWN });
    await expect(repository.save(EDIT_TOKEN, PLAN)).rejects.toMatchObject({ kind: CloudErrorKind.UNKNOWN });
    await expect(repository.listShared()).rejects.toMatchObject({ kind: CloudErrorKind.UNKNOWN });
    expect(await repository.open(EDIT_TOKEN)).toBeNull();
  });

  it('게이트웨이 실패는 분류를 그대로 전달한다', async () => {
    const fake = createFakeGateway();
    const repository = new PlanShareRepository(fake.gateway);

    fake.failNext('rpc', CloudErrorKind.SHARE_FORBIDDEN);

    await expect(repository.save(EDIT_TOKEN, PLAN)).rejects.toBeInstanceOf(CloudRequestError);
    fake.failNext('rpc', CloudErrorKind.SUBSCRIPTION_REQUIRED);
    await expect(
      repository.setStatus('plan-a', { isViewEnabled: true, isEditEnabled: true, shouldRotateEdit: false }),
    ).rejects.toMatchObject({ kind: CloudErrorKind.SUBSCRIPTION_REQUIRED });
  });
});

describe('서버 오류 코드 → 한글 문구 (F31)', () => {
  it('구독 필요·공유 권한 없음을 마이그레이션과 같은 메시지로 분류한다', () => {
    expect(SUBSCRIPTION_REQUIRED_MESSAGE).toBe('RIDGELINE_SUBSCRIPTION_REQUIRED');
    expect(SHARE_FORBIDDEN_MESSAGE).toBe('RIDGELINE_SHARE_FORBIDDEN');
    expect(classifyCloudError({ code: 'P0001', message: 'RIDGELINE_SUBSCRIPTION_REQUIRED' })).toBe(
      CloudErrorKind.SUBSCRIPTION_REQUIRED,
    );
    expect(classifyCloudError({ code: 'P0001', message: 'RIDGELINE_SHARE_FORBIDDEN', status: 400 })).toBe(
      CloudErrorKind.SHARE_FORBIDDEN,
    );
    expect(toCloudRequestError({ code: 'P0001', message: 'RIDGELINE_SHARE_FORBIDDEN' }, 400).kind).toBe(
      CloudErrorKind.SHARE_FORBIDDEN,
    );
    expect(classifyCloudError({ code: '22023', message: 'RIDGELINE_INVALID_PLAN', status: 400 })).toBe(
      CloudErrorKind.UNKNOWN,
    );
  });

  it('문구는 원문·토큰 없이 한글로', () => {
    expect(toCloudErrorMessage(CloudErrorKind.SUBSCRIPTION_REQUIRED)).toBe(
      'Trail Studio Plus 구독이 필요한 기능입니다.',
    );
    expect(toCloudErrorMessage(CloudErrorKind.SHARE_FORBIDDEN)).toBe(
      '이 공유 계획을 바꿀 권한이 없습니다. 링크가 꺼졌거나 새로 만들어졌을 수 있습니다.',
    );
    expect(new CloudRequestError(CloudErrorKind.SHARE_FORBIDDEN).message).not.toContain('RIDGELINE');
  });
});
