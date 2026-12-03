import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { CloudSettingsRepository } from '@renderer/cloud/CloudSettingsRepository';
import { CloudTable } from '@renderer/cloud/CloudTable';
import type { SettingsSync } from '@renderer/cloud/SettingsSync';
import { createSettingsSync, SETTINGS_SAVE_DEBOUNCE_MS } from '@renderer/cloud/SettingsSync';
import { BaseMapId } from '@renderer/model/BaseMapId';
import { LayerId } from '@renderer/model/LayerId';
import { useLayerStore } from '@renderer/state/LayerStore';
import { showToast } from '@renderer/state/ToastStore';
import { createFakeGateway } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));

const SERVER_SETTINGS = {
  version: 1,
  visibility: { [LayerId.TRAILS]: false, unknown: true },
  exaggeration: 1.8,
};

describe('설정 동기화 (LayerStore ↔ user_settings)', () => {
  let sync: SettingsSync | null = null;

  const startSync = (fake: ReturnType<typeof createFakeGateway>) => {
    sync = createSettingsSync({ repository: new CloudSettingsRepository(fake.gateway) });

    return sync.start();
  };

  const upsertCount = (fake: ReturnType<typeof createFakeGateway>): number =>
    fake.operationsOf(CloudTable.USER_SETTINGS).filter((operation) => operation === 'upsert').length;

  beforeEach(() => {
    vi.useFakeTimers();
    useLayerStore.getState().resetLayers();
    vi.mocked(showToast).mockClear();
  });

  afterEach(() => {
    sync?.stop();
    sync = null;
    vi.useRealTimers();
  });

  it('불러오기가 끝나기 전에는 저장하지 않고, 서버 값을 적용한 뒤에도 다시 저장하지 않는다', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.USER_SETTINGS, [{ data: SERVER_SETTINGS }]);

    const hold = fake.holdNext('select');
    const started = startSync(fake);

    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS * 3);

    expect(upsertCount(fake)).toBe(0);

    hold.release();
    await started;

    const state = useLayerStore.getState();

    expect(state.visibility[LayerId.TRAILS]).toBe(false);
    expect(state.visibility[LayerId.SATELLITE]).toBe(true);
    expect(state.exaggeration).toBe(1.8);

    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS * 3);

    expect(upsertCount(fake)).toBe(0);
  });

  it('불러오는 동안 바꾼 값은 서버 값으로 덮지 않고, 불러오기가 끝난 뒤 저장한다', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.USER_SETTINGS, [
      { data: { ...SERVER_SETTINGS, visibility: { [LayerId.POIS]: false } } },
    ]);

    const hold = fake.holdNext('select');
    const started = startSync(fake);

    useLayerStore.getState().toggleLayer(LayerId.TRAILS);
    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS * 2);

    expect(upsertCount(fake)).toBe(0);

    hold.release();
    await started;

    expect(useLayerStore.getState().visibility[LayerId.TRAILS]).toBe(false);
    expect(useLayerStore.getState().visibility[LayerId.POIS]).toBe(true);

    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS);

    expect(upsertCount(fake)).toBe(1);
  });

  it('변경은 1.5초 디바운스로 마지막 값만 한 번 저장한다', async () => {
    const fake = createFakeGateway();

    await startSync(fake);

    useLayerStore.getState().toggleLayer(LayerId.TRAILS);
    await vi.advanceTimersByTimeAsync(500);
    useLayerStore.getState().setExaggeration(1.6);
    await vi.advanceTimersByTimeAsync(500);
    useLayerStore.getState().toggleLayer(LayerId.POIS);
    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS - 1);

    expect(upsertCount(fake)).toBe(0);

    await vi.advanceTimersByTimeAsync(1);

    expect(upsertCount(fake)).toBe(1);

    const saved = fake.tables.get(CloudTable.USER_SETTINGS)?.[0]?.data as {
      visibility: Record<string, boolean>;
      exaggeration: number;
    };

    expect(saved.visibility[LayerId.TRAILS]).toBe(false);
    expect(saved.visibility[LayerId.POIS]).toBe(false);
    expect(saved.exaggeration).toBe(1.6);
  });

  it('값이 서버에 저장된 것과 같아지면 저장하지 않는다', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.USER_SETTINGS, [{ data: SERVER_SETTINGS }]);
    await startSync(fake);

    useLayerStore.getState().toggleLayer(LayerId.TRAILS);
    useLayerStore.getState().toggleLayer(LayerId.TRAILS);
    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS);

    expect(upsertCount(fake)).toBe(0);
  });

  it('저장 실패 토스트는 세션당 한 번만 띄운다', async () => {
    const fake = createFakeGateway();

    await startSync(fake);
    fake.failNext('upsert', CloudErrorKind.NETWORK);
    fake.failNext('upsert', CloudErrorKind.NETWORK);

    useLayerStore.getState().toggleLayer(LayerId.TRAILS);
    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS);
    useLayerStore.getState().toggleLayer(LayerId.POIS);
    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS);

    expect(upsertCount(fake)).toBe(2);
    expect(showToast).toHaveBeenCalledTimes(1);
  });

  it('stop하면 대기 중인 저장을 취소하고, 이후 변경도 저장하지 않는다', async () => {
    const fake = createFakeGateway();

    await startSync(fake);

    useLayerStore.getState().toggleLayer(LayerId.TRAILS);
    sync?.stop();
    useLayerStore.getState().toggleLayer(LayerId.POIS);
    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS * 3);

    expect(upsertCount(fake)).toBe(0);
  });

  it('배경 지도 선택을 저장하고, 서버 값을 불러와 적용한다 (F15)', async () => {
    const fake = createFakeGateway();

    await startSync(fake);

    expect(useLayerStore.getState().baseMap).toBe(BaseMapId.SATELLITE);

    useLayerStore.getState().setBaseMap(BaseMapId.STANDARD);
    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS);

    expect(upsertCount(fake)).toBe(1);
    expect((fake.tables.get(CloudTable.USER_SETTINGS)?.[0]?.data as { baseMap: string }).baseMap).toBe(
      BaseMapId.STANDARD,
    );

    // 같은 값을 다시 고르면 저장하지 않는다
    useLayerStore.getState().setBaseMap(BaseMapId.STANDARD);
    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS);

    expect(upsertCount(fake)).toBe(1);

    sync?.stop();
    useLayerStore.getState().resetLayers();

    expect(useLayerStore.getState().baseMap).toBe(BaseMapId.SATELLITE);

    await startSync(fake);

    expect(useLayerStore.getState().baseMap).toBe(BaseMapId.STANDARD);

    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS * 3);

    expect(upsertCount(fake)).toBe(1);
  });

  it.each([
    ['baseMap이 없는 이전 설정', SERVER_SETTINGS],
    ['모르는 baseMap 값', { ...SERVER_SETTINGS, baseMap: 'topo' }],
  ])('%s은 위성영상으로 시작하고 다시 저장하지 않는다 (F15)', async (_label, data) => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.USER_SETTINGS, [{ data }]);
    await startSync(fake);

    expect(useLayerStore.getState().baseMap).toBe(BaseMapId.SATELLITE);
    expect(useLayerStore.getState().visibility[LayerId.TRAILS]).toBe(false);

    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS * 3);

    expect(upsertCount(fake)).toBe(0);
  });

  it('불러오는 동안 고른 배경 지도는 서버 값으로 덮지 않고, 불러오기 뒤 저장한다 (F15)', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.USER_SETTINGS, [{ data: { ...SERVER_SETTINGS, baseMap: BaseMapId.SATELLITE } }]);

    const hold = fake.holdNext('select');
    const started = startSync(fake);

    useLayerStore.getState().setBaseMap(BaseMapId.STANDARD);
    hold.release();
    await started;

    expect(useLayerStore.getState().baseMap).toBe(BaseMapId.STANDARD);

    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS);

    expect(upsertCount(fake)).toBe(1);
    expect((fake.tables.get(CloudTable.USER_SETTINGS)?.[0]?.data as { baseMap: string }).baseMap).toBe(
      BaseMapId.STANDARD,
    );
  });

  it('stop 뒤에 도착한 불러오기 결과는 적용하지 않는다', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.USER_SETTINGS, [{ data: SERVER_SETTINGS }]);

    const hold = fake.holdNext('select');
    const started = startSync(fake);

    sync?.stop();
    hold.release();
    await started;

    expect(useLayerStore.getState().visibility[LayerId.TRAILS]).toBe(true);
    expect(useLayerStore.getState().exaggeration).not.toBe(1.8);
  });
});
