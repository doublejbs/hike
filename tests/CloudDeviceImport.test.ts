import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { CloudRequestError } from '@renderer/cloud/CloudRequestError';
import { createCloudSession, getActiveCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudTable } from '@renderer/cloud/CloudTable';
import type { DevicePlanImportDependencies } from '@renderer/cloud/DevicePlanImport';
import {
  checkDevicePlanImport,
  dismissDevicePlanImport,
  importDevicePlans,
  toDeviceImportFlagKey,
} from '@renderer/cloud/DevicePlanImport';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { DeviceImportStatus } from '@renderer/model/DeviceImportStatus';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { useDeviceImportStore } from '@renderer/state/DeviceImportStore';
import { showToast } from '@renderer/state/ToastStore';
import { at, createFakeGateway, createPlanFixture, flushPromises } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));

const createMemoryStorage = () => {
  const values = new Map<string, string>();

  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
};

describe('기기 계획 가져오기', () => {
  let fake: ReturnType<typeof createFakeGateway>;
  let storage: ReturnType<typeof createMemoryStorage>;

  const createDependencies = (devicePlans: RoutePlan[]): DevicePlanImportDependencies => ({
    listDevicePlans: vi.fn(async () => devicePlans),
    storage,
  });

  beforeEach(() => {
    fake = createFakeGateway();
    storage = createMemoryStorage();
    resetUserData();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
    vi.mocked(showToast).mockClear();
  });

  afterEach(() => {
    setActiveCloudSession(null);
  });

  it('기기에 계획이 있으면 개수와 함께 배너를 띄운다', async () => {
    await checkDevicePlanImport(createDependencies([createPlanFixture('a'), createPlanFixture('b')]));

    expect(useDeviceImportStore.getState()).toMatchObject({ status: DeviceImportStatus.OFFERED, count: 2 });
  });

  it('기기에 계획이 없거나 이미 처리한 계정이면 띄우지 않는다', async () => {
    await checkDevicePlanImport(createDependencies([]));

    expect(useDeviceImportStore.getState().status).toBe(DeviceImportStatus.HIDDEN);

    storage.setItem(toDeviceImportFlagKey('user-1'), '1');
    await checkDevicePlanImport(createDependencies([createPlanFixture('a')]));

    expect(useDeviceImportStore.getState().status).toBe(DeviceImportStatus.HIDDEN);
  });

  it('처리 여부는 계정별로 기억한다', async () => {
    storage.setItem(toDeviceImportFlagKey('user-2'), '1');
    await checkDevicePlanImport(createDependencies([createPlanFixture('a')]));

    expect(useDeviceImportStore.getState().status).toBe(DeviceImportStatus.OFFERED);
  });

  it('서버에 더 최신인 같은 id는 건너뛰고, 나머지는 updatedAt을 보존해 올린다 (기기 쪽은 지우지 않음)', async () => {
    fake.setRows(CloudTable.PLANS, [
      { id: 'same', data: createPlanFixture('same', at(9)), updated_at: at(9) },
      { id: 'older', data: createPlanFixture('older', at(1)), updated_at: at(1) },
    ]);

    const devicePlans = [
      createPlanFixture('same', at(5)),
      createPlanFixture('older', at(4)),
      createPlanFixture('new', at(3)),
    ];
    const dependencies = createDependencies(devicePlans);
    const onImported = vi.fn(async () => undefined);

    await checkDevicePlanImport(dependencies);
    await importDevicePlans(onImported, dependencies);

    const upserts = fake.calls.filter((call) => call.operation === 'upsert');
    const uploaded = upserts.flatMap(
      (call) => call.payload.rows as Array<{ id: string; updated_at: string }>,
    );

    expect(uploaded.map((row) => [row.id, row.updated_at])).toEqual([
      ['older', at(4)],
      ['new', at(3)],
    ]);
    expect(fake.calls.some((call) => call.operation === 'delete')).toBe(false);
    expect(Object.keys(dependencies)).not.toContain('deleteDevicePlan');
    expect(storage.getItem(toDeviceImportFlagKey('user-1'))).not.toBeNull();
    expect(useDeviceImportStore.getState().status).toBe(DeviceImportStatus.HIDDEN);
    expect(onImported).toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining('1개는 건너뛰었습니다'),
      ToastLevel.SUCCESS,
    );
  });

  it('계정의 계획 목록을 읽지 못하면 올리지 않고 배너를 남긴다', async () => {
    const dependencies = createDependencies([createPlanFixture('a')]);

    await checkDevicePlanImport(dependencies);
    fake.failNext('select', CloudErrorKind.NETWORK);
    await importDevicePlans(async () => undefined, dependencies);

    expect(fake.calls.some((call) => call.operation === 'upsert')).toBe(false);
    expect(storage.getItem(toDeviceImportFlagKey('user-1'))).toBeNull();
    expect(useDeviceImportStore.getState().status).toBe(DeviceImportStatus.OFFERED);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('네트워크'), ToastLevel.DANGER);
  });

  it('가져오는 동안 다른 목록 조회가 성공해도 가져오기의 서버 목록 실패를 놓치지 않는다 (upsert 0회)', async () => {
    const dependencies = createDependencies([createPlanFixture('a', at(5))]);
    const session = getActiveCloudSession();

    await checkDevicePlanImport(dependencies);

    const hold = fake.holdNext('select');
    const pending = importDevicePlans(async () => undefined, dependencies);

    await flushPromises();
    await session?.plans.list();
    fake.failNext('select', CloudErrorKind.NETWORK);
    hold.release();
    await pending;

    expect(fake.calls.filter((call) => call.operation === 'upsert')).toHaveLength(0);
    expect(storage.getItem(toDeviceImportFlagKey('user-1'))).toBeNull();
    expect(useDeviceImportStore.getState().status).toBe(DeviceImportStatus.OFFERED);
  });

  it('올리는 도중 계정이 바뀌면 즉시 멈추고 스토어·플래그·토스트를 건드리지 않는다', async () => {
    const dependencies = createDependencies([createPlanFixture('a', at(5)), createPlanFixture('b', at(4))]);
    const onImported = vi.fn(async () => undefined);

    await checkDevicePlanImport(dependencies);

    const hold = fake.holdNext('upsert');
    const pending = importDevicePlans(onImported, dependencies);

    await flushPromises();
    setActiveCloudSession(createCloudSession('user-2', createFakeGateway().gateway));
    useDeviceImportStore.getState().offer(7);
    hold.release();
    await pending;

    expect(fake.calls.filter((call) => call.operation === 'upsert')).toHaveLength(1);
    expect(useDeviceImportStore.getState()).toMatchObject({ status: DeviceImportStatus.OFFERED, count: 7 });
    expect(storage.values.size).toBe(0);
    expect(showToast).not.toHaveBeenCalled();
    expect(onImported).not.toHaveBeenCalled();
  });

  it('올리기 직전에 계정이 바뀌었으면 요청을 보내지 않는다', async () => {
    const dependencies = createDependencies([createPlanFixture('a', at(5))]);

    await checkDevicePlanImport(dependencies);

    const hold = fake.holdNext('select');
    const pending = importDevicePlans(async () => undefined, dependencies);

    await flushPromises();
    setActiveCloudSession(null);
    hold.release();
    await pending;

    expect(fake.calls.filter((call) => call.operation === 'upsert')).toHaveLength(0);
  });

  it('서버의 깨진 행도 개수 한도에 넣어 계산한다', async () => {
    const rows = Array.from({ length: 199 }, (_, index) => ({
      id: `broken-${index}`,
      data: { id: `broken-${index}` },
      updated_at: at(1),
    }));

    fake.setRows(CloudTable.PLANS, rows);

    const dependencies = createDependencies([createPlanFixture('a', at(5)), createPlanFixture('b', at(4))]);

    await checkDevicePlanImport(dependencies);
    await importDevicePlans(async () => undefined, dependencies);

    const uploaded = fake.calls
      .filter((call) => call.operation === 'upsert')
      .flatMap((call) => call.payload.rows as Array<{ id: string }>);

    expect(uploaded.map((row) => row.id)).toEqual(['a']);
  });

  it('도중에 개수 한도로 거부되면 오류가 아니라 한도 안내로 알린다', async () => {
    const dependencies = createDependencies([createPlanFixture('a', at(5)), createPlanFixture('b', at(4))]);

    const originalUpsert = fake.gateway.upsertRows;
    let upsertCount = 0;

    // 첫 계획은 올라가고 두 번째에서 서버 개수 한도에 걸린다
    fake.gateway.upsertRows = async (...args) => {
      upsertCount += 1;

      if (upsertCount === 2) {
        throw new CloudRequestError(CloudErrorKind.LIMIT_EXCEEDED);
      }

      await originalUpsert(...args);
    };
    await checkDevicePlanImport(dependencies);
    await importDevicePlans(async () => undefined, dependencies);

    const message = vi.mocked(showToast).mock.calls[0]?.[0] ?? '';

    expect(message).toContain('계획 1개를 계정으로 가져왔습니다.');
    expect(message).toContain('한도');
    expect(message).not.toContain('오류');
  });

  it('하나도 올리지 못하면 플래그를 남기지 않는다', async () => {
    const dependencies = createDependencies([createPlanFixture('a')]);

    await checkDevicePlanImport(dependencies);
    fake.failNext('upsert', CloudErrorKind.LIMIT_EXCEEDED);
    await importDevicePlans(async () => undefined, dependencies);

    expect(storage.getItem(toDeviceImportFlagKey('user-1'))).toBeNull();
    expect(useDeviceImportStore.getState().status).toBe(DeviceImportStatus.OFFERED);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('개수'), ToastLevel.DANGER);
  });

  it('닫으면 플래그를 남기고 배너를 숨긴다', async () => {
    const dependencies = createDependencies([createPlanFixture('a')]);

    await checkDevicePlanImport(dependencies);
    dismissDevicePlanImport(dependencies);

    expect(storage.getItem(toDeviceImportFlagKey('user-1'))).not.toBeNull();
    expect(useDeviceImportStore.getState().status).toBe(DeviceImportStatus.HIDDEN);
  });
});
