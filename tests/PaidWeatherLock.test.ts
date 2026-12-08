import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanInterval } from '@shared/billing/PlanInterval';
import type { Subscription } from '@shared/billing/Subscription';
import { SubscriptionStatus } from '@shared/billing/SubscriptionStatus';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import { loadWeatherIfAllowed, selectMountain } from '@renderer/service/MountainService';
import { startPaidWeatherSync } from '@renderer/service/PaidWeatherSync';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { createMountainFixture, flushPromises } from './CloudFakes';
import { FUTURE_END } from './SubscriptionFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/map/CameraMoves', () => ({ flyToSummit: vi.fn() }));
vi.mock('@renderer/cloud/RecentService', () => ({ recordRecentMountain: vi.fn(async () => undefined) }));

const WEATHER = { hourly: [] };

const SUBSCRIPTION: Subscription = {
  planInterval: PlanInterval.MONTH,
  status: SubscriptionStatus.ACTIVE,
  currentPeriodStart: '2026-01-01T00:00:00.000Z',
  currentPeriodEnd: FUTURE_END,
  nextChargeAt: FUTURE_END,
  cardIssuerCode: '61',
  cardNumberMasked: '43301234****123*',
};

/** 구독자로 읽힌 상태 */
const unlock = () => {
  useSubscriptionStore.getState().setLoaded(SUBSCRIPTION, Date.now(), false);
};

/** 무료(구독 없음)로 읽힌 상태 */
const lock = () => {
  useSubscriptionStore.getState().setLoaded(null, Date.now(), false);
};

describe('기상 예보 잠금 (Plus 전용)', () => {
  const fetchWeather = vi.fn(async () => WEATHER);

  beforeEach(() => {
    resetUserData();
    useSubscriptionStore.getState().reset();
    useExploreStore.getState().setMountain(null);
    useExploreStore.getState().setWeather(null, LoadState.IDLE);
    fetchWeather.mockClear();
    vi.stubGlobal('window', {
      hike: {
        fetchWeather,
        fetchTrailNetwork: vi.fn(async () => ({ trails: [] })),
        fetchPhotos: vi.fn(async () => []),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('잠긴 동안 산을 골라도 예보를 요청하지 않고 IDLE로 둔다', async () => {
    lock();
    await selectMountain(createMountainFixture('bukhan'), { fly: false });

    expect(fetchWeather).not.toHaveBeenCalled();
    expect(useExploreStore.getState().weatherState).toBe(LoadState.IDLE);
  });

  it('구독 상태를 아직 읽지 않았으면(IDLE) 잠긴 것으로 보고 요청하지 않는다', async () => {
    await selectMountain(createMountainFixture('bukhan'), { fly: false });

    expect(fetchWeather).not.toHaveBeenCalled();
  });

  it('풀려 있으면 산을 고를 때 예보를 요청한다', async () => {
    unlock();
    await selectMountain(createMountainFixture('bukhan'), { fly: false });

    expect(fetchWeather).toHaveBeenCalledTimes(1);
    expect(useExploreStore.getState().weatherState).toBe(LoadState.READY);
  });

  it('loadWeatherIfAllowed: 잠겨 있거나, 산이 없거나, 이미 불러왔으면 요청하지 않는다', async () => {
    lock();
    useExploreStore.getState().setMountain(createMountainFixture('bukhan'));
    await loadWeatherIfAllowed();

    expect(fetchWeather).not.toHaveBeenCalled();

    unlock();
    useExploreStore.getState().setMountain(null);
    await loadWeatherIfAllowed();

    expect(fetchWeather).not.toHaveBeenCalled();

    useExploreStore.getState().setMountain(createMountainFixture('bukhan'));
    useExploreStore.getState().setWeather(null, LoadState.ERROR);
    await loadWeatherIfAllowed();

    expect(fetchWeather).not.toHaveBeenCalled();

    useExploreStore.getState().setWeather(null, LoadState.IDLE);
    await loadWeatherIfAllowed();

    expect(fetchWeather).toHaveBeenCalledTimes(1);
  });

  describe('startPaidWeatherSync', () => {
    let stop: (() => void) | null = null;

    afterEach(() => {
      stop?.();
      stop = null;
    });

    it('잠긴 동안은 요청하지 않고, 풀리면 예보가 IDLE일 때 한 번만 요청한다', async () => {
      lock();
      await selectMountain(createMountainFixture('bukhan'), { fly: false });
      stop = startPaidWeatherSync();
      await flushPromises();

      expect(fetchWeather).not.toHaveBeenCalled();

      unlock();
      await flushPromises();

      expect(fetchWeather).toHaveBeenCalledTimes(1);
      expect(useExploreStore.getState().weatherState).toBe(LoadState.READY);

      // 풀린 채로 다시 읽어도(같은 값) 다시 요청하지 않는다
      unlock();
      await flushPromises();

      expect(fetchWeather).toHaveBeenCalledTimes(1);
    });

    it('풀렸을 때 예보가 IDLE이 아니면(이미 받았거나 실패) 요청하지 않는다', async () => {
      lock();
      useExploreStore.getState().setMountain(createMountainFixture('bukhan'));
      useExploreStore.getState().setWeather(null, LoadState.ERROR);
      stop = startPaidWeatherSync();
      unlock();
      await flushPromises();

      expect(fetchWeather).not.toHaveBeenCalled();
    });

    it('시작할 때 이미 풀려 있으면 한 번 불러오고, 멈춘 뒤에는 반응하지 않는다', async () => {
      unlock();
      useExploreStore.getState().setMountain(createMountainFixture('bukhan'));
      stop = startPaidWeatherSync();
      await flushPromises();

      expect(fetchWeather).toHaveBeenCalledTimes(1);

      stop();
      stop = null;
      lock();
      useExploreStore.getState().setWeather(null, LoadState.IDLE);
      unlock();
      await flushPromises();

      expect(fetchWeather).toHaveBeenCalledTimes(1);
    });
  });
});
