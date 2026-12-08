import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUBSCRIBER_PLAN_LIMIT } from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { BetaAccessRepository } from '@renderer/cloud/BetaAccessRepository';
import { registerAuthExpiredHandler } from '@renderer/cloud/CloudErrorReporter';
import type { CloudGateway } from '@renderer/cloud/CloudGateway';
import { CloudRequestError } from '@renderer/cloud/CloudRequestError';
import { createCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { isFeatureAvailable, loadSubscription } from '@renderer/cloud/SubscriptionService';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import {
  selectCanUseFeature,
  selectEntitlement,
  useSubscriptionStore,
} from '@renderer/state/SubscriptionStore';
import { BETA_OPEN_NOTICE, describeBetaNotice } from '@renderer/ui/billing/SubscriptionDisplay';
import { createFakeGateway } from './CloudFakes';
import { createSubscriptionRow } from './SubscriptionFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));

const readEntitlement = () => selectEntitlement(useSubscriptionStore.getState());

/** 지정한 테이블 읽기만 kind 오류로 실패시키는 게이트웨이 (다른 테이블 읽기는 그대로) */
const failTableRead = (
  gateway: CloudGateway,
  target: CloudTable,
  kind: CloudErrorKind = CloudErrorKind.NETWORK,
): CloudGateway => ({
  ...gateway,
  selectRows: async (table, columns, order) => {
    if (table === target) {
      throw new CloudRequestError(kind);
    }

    return gateway.selectRows(table, columns, order);
  },
});

/** app_settings 읽기만 실패시키는 게이트웨이 (구독 읽기는 그대로) */
const failBetaRead = (gateway: CloudGateway, kind?: CloudErrorKind): CloudGateway =>
  failTableRead(gateway, CloudTable.APP_SETTINGS, kind);

/** app_settings 읽기를 release를 부를 때까지 붙잡아 두는 게이트웨이 */
const holdBetaRead = (gateway: CloudGateway) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const wrapped: CloudGateway = {
    ...gateway,
    selectRows: async (table, columns, order) => {
      if (table === CloudTable.APP_SETTINGS) {
        await held;
      }

      return gateway.selectRows(table, columns, order);
    },
  };

  return { gateway: wrapped, release: () => release() };
};

describe('BetaAccessRepository (베타 설정 읽기)', () => {
  it('app_settings의 beta_open 열만 읽고 true면 true', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.APP_SETTINGS, [{ beta_open: true }]);

    await expect(new BetaAccessRepository(fake.gateway).loadIsBetaOpen()).resolves.toBe(true);
    expect(fake.calls).toEqual([
      {
        operation: 'select',
        table: CloudTable.APP_SETTINGS,
        payload: { columns: ['beta_open'], order: undefined },
      },
    ]);
    expect(CloudTable.APP_SETTINGS).toBe('app_settings');
  });

  it('false·행 없음·null·boolean 아닌 값이면 false(닫힘)', async () => {
    const fake = createFakeGateway();
    const repository = new BetaAccessRepository(fake.gateway);

    for (const rows of [[{ beta_open: false }], [], [{ beta_open: null }], [{ beta_open: 'true' }], [{}]]) {
      fake.setRows(CloudTable.APP_SETTINGS, rows);

      await expect(repository.loadIsBetaOpen()).resolves.toBe(false);
    }
  });

  it('인증 만료 밖의 읽기 오류(네트워크·테이블 없음 등)는 reject하지 않고 false(닫힘)', async () => {
    const fake = createFakeGateway();
    const repository = new BetaAccessRepository(fake.gateway);

    fake.setRows(CloudTable.APP_SETTINGS, [{ beta_open: true }]);

    for (const kind of [CloudErrorKind.NETWORK, CloudErrorKind.UNKNOWN]) {
      fake.failNext('select', kind);

      await expect(repository.loadIsBetaOpen()).resolves.toBe(false);
    }

    // 테이블이 없을 때 PostgREST가 돌려주는 원본 오류 (분류 전)
    const missingTable: CloudGateway = {
      ...fake.gateway,
      selectRows: async () => {
        throw { code: '42P01', message: 'relation "public.app_settings" does not exist' };
      },
    };

    await expect(new BetaAccessRepository(missingTable).loadIsBetaOpen()).resolves.toBe(false);
  });

  it('인증 만료는 분류된 CloudRequestError(AUTH_EXPIRED)로 reject', async () => {
    const fake = createFakeGateway();

    fake.failNext('select', CloudErrorKind.AUTH_EXPIRED);

    const result = new BetaAccessRepository(fake.gateway).loadIsBetaOpen();

    await expect(result).rejects.toBeInstanceOf(CloudRequestError);
    await expect(result).rejects.toMatchObject({ kind: CloudErrorKind.AUTH_EXPIRED });
  });
});

describe('SubscriptionStore 셀렉터 — 베타 (READY일 때만 반영)', () => {
  beforeEach(() => {
    useSubscriptionStore.getState().reset();
  });

  afterEach(() => {
    useSubscriptionStore.getState().reset();
  });

  it('READY + 베타 개방: 구독 없이도 한도 200·모든 유료 기능', () => {
    useSubscriptionStore.getState().setLoaded(null, Date.now(), true);

    expect(useSubscriptionStore.getState().isBetaOpen).toBe(true);
    expect(readEntitlement()).toMatchObject({
      isSubscriber: false,
      planLimit: SUBSCRIBER_PLAN_LIMIT,
      isBetaOpen: true,
    });

    for (const feature of Object.values(PaidFeature)) {
      expect(selectCanUseFeature(feature)(useSubscriptionStore.getState())).toBe(true);
    }
  });

  it('READY가 아니면(IDLE·LOADING·ERROR) 베타 값이 있어도 무료', () => {
    for (const loadState of [LoadState.IDLE, LoadState.LOADING, LoadState.ERROR]) {
      useSubscriptionStore.setState({ loadState, isBetaOpen: true, subscription: null });

      expect(readEntitlement()).toMatchObject({ isSubscriber: false, planLimit: 3, isBetaOpen: false });
      expect(selectCanUseFeature(PaidFeature.FLYTHROUGH)(useSubscriptionStore.getState())).toBe(false);
    }
  });

  it('읽기 실패(setLoadFailed)·reset은 베타를 닫힘으로 되돌린다', () => {
    useSubscriptionStore.getState().setLoaded(null, Date.now(), true);
    useSubscriptionStore.getState().setLoadFailed();

    expect(useSubscriptionStore.getState().isBetaOpen).toBe(false);

    useSubscriptionStore.getState().setLoaded(null, Date.now(), true);
    useSubscriptionStore.getState().reset();

    expect(useSubscriptionStore.getState().isBetaOpen).toBe(false);
  });
});

describe('SubscriptionService — 베타 설정 함께 읽기', () => {
  let fake: ReturnType<typeof createFakeGateway>;

  const openSession = (gateway: CloudGateway) => {
    setActiveCloudSession(createCloudSession('user-1', gateway));
  };

  beforeEach(() => {
    fake = createFakeGateway();
    resetUserData();
  });

  afterEach(() => {
    registerAuthExpiredHandler(null);
    setActiveCloudSession(null);
    resetUserData();
  });

  it('구독 읽기 때 베타 설정도 읽어 스토어에 둔다', async () => {
    fake.setRows(CloudTable.APP_SETTINGS, [{ beta_open: true }]);
    openSession(fake.gateway);

    await loadSubscription();

    expect(fake.operationsOf(CloudTable.SUBSCRIPTIONS)).toEqual(['select']);
    expect(fake.operationsOf(CloudTable.APP_SETTINGS)).toEqual(['select']);
    expect(useSubscriptionStore.getState()).toMatchObject({ loadState: LoadState.READY, isBetaOpen: true });
    expect(readEntitlement()).toMatchObject({ isSubscriber: false, planLimit: SUBSCRIBER_PLAN_LIMIT });
    expect(isFeatureAvailable(PaidFeature.FLYTHROUGH)).toBe(true);
  });

  it('베타 설정 읽기만 실패하면 구독 읽기는 성공(READY), 베타는 닫힘', async () => {
    fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);
    fake.setRows(CloudTable.APP_SETTINGS, [{ beta_open: true }]);
    openSession(failBetaRead(fake.gateway));

    await loadSubscription();

    expect(useSubscriptionStore.getState()).toMatchObject({ loadState: LoadState.READY, isBetaOpen: false });
    expect(readEntitlement().isSubscriber).toBe(true);
  });

  it('베타 설정 읽기 실패 + 구독 없음이면 잠금', async () => {
    fake.setRows(CloudTable.APP_SETTINGS, [{ beta_open: true }]);
    openSession(failBetaRead(fake.gateway));

    await loadSubscription();

    expect(useSubscriptionStore.getState().loadState).toBe(LoadState.READY);
    expect(isFeatureAvailable(PaidFeature.EXPORT)).toBe(false);
  });

  it('베타 설정 읽기가 인증 만료면 로그아웃 처리를 부르고 ERROR·잠금', async () => {
    const handler = vi.fn();

    registerAuthExpiredHandler(handler);
    fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);
    fake.setRows(CloudTable.APP_SETTINGS, [{ beta_open: true }]);
    openSession(failBetaRead(fake.gateway, CloudErrorKind.AUTH_EXPIRED));

    await loadSubscription();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(useSubscriptionStore.getState()).toMatchObject({ loadState: LoadState.ERROR, isBetaOpen: false });
  });

  it('구독 읽기가 실패하면 베타가 열려 있어도 ERROR·잠금', async () => {
    fake.setRows(CloudTable.APP_SETTINGS, [{ beta_open: true }]);
    openSession(failTableRead(fake.gateway, CloudTable.SUBSCRIPTIONS));

    await loadSubscription();

    expect(useSubscriptionStore.getState()).toMatchObject({ loadState: LoadState.ERROR, isBetaOpen: false });
    expect(isFeatureAvailable(PaidFeature.EXPORT)).toBe(false);
  });

  it('베타 설정을 읽는 사이 계정이 바뀌면 결과를 버린다 (새 세션의 스토어는 그대로)', async () => {
    fake.setRows(CloudTable.APP_SETTINGS, [{ beta_open: true }]);

    const hold = holdBetaRead(fake.gateway);

    openSession(hold.gateway);

    const pending = loadSubscription();

    resetUserData();
    setActiveCloudSession(createCloudSession('user-2', fake.gateway));
    hold.release();
    await pending;

    expect(useSubscriptionStore.getState()).toMatchObject({
      loadState: LoadState.IDLE,
      subscription: null,
      isBetaOpen: false,
    });
  });

  it('DB에서 베타를 끄면 다음 읽기 때 잠긴다', async () => {
    fake.setRows(CloudTable.APP_SETTINGS, [{ beta_open: true }]);
    openSession(fake.gateway);
    await loadSubscription();
    expect(isFeatureAvailable(PaidFeature.WEATHER)).toBe(true);

    fake.setRows(CloudTable.APP_SETTINGS, [{ beta_open: false }]);
    await loadSubscription();

    expect(useSubscriptionStore.getState().isBetaOpen).toBe(false);
    expect(isFeatureAvailable(PaidFeature.WEATHER)).toBe(false);
  });
});

describe('describeBetaNotice (구독 화면 베타 안내)', () => {
  it('베타가 열려 있을 때만 안내 문구', () => {
    expect(describeBetaNotice(true)).toBe(BETA_OPEN_NOTICE);
    expect(describeBetaNotice(false)).toBeNull();
  });
});
