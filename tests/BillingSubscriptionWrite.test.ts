import { describe, expect, it, vi } from 'vitest';
import { BillingErrorCode } from '../supabase/functions/_shared/BillingErrorCode.ts';
import type { BillingDeps } from '../supabase/functions/_shared/BillingDeps.ts';
import type {
  BillingStorePort,
  SubscriptionContent,
  SubscriptionRecord,
  SubscriptionWrite,
} from '../supabase/functions/_shared/BillingStorePort.ts';
import { writeFirstSubscription } from '../supabase/functions/_shared/FirstSubscription.ts';
import { PlanInterval } from '../supabase/functions/_shared/PlanInterval.ts';
import { createInitialState } from '../supabase/functions/_shared/RenewalDecision.ts';
import { SubscriptionStatus } from '../supabase/functions/_shared/SubscriptionStatus.ts';
import {
  MAX_SUBSCRIPTION_WRITE_ATTEMPTS,
  updateSubscription,
} from '../supabase/functions/_shared/SubscriptionUpdate.ts';
import { SubscriptionWriteMode } from '../supabase/functions/_shared/SubscriptionWriteMode.ts';
import { SubscriptionWriteResult } from '../supabase/functions/_shared/SubscriptionWriteResult.ts';
import { UpdateDecisionKind } from '../supabase/functions/_shared/UpdateDecisionKind.ts';
import { UpdateOutcomeKind } from '../supabase/functions/_shared/UpdateOutcomeKind.ts';

const USER_ID = '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10';
const NOW_MS = Date.parse('2026-12-03T01:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

const createRecord = (version: number, status: SubscriptionStatus = SubscriptionStatus.ACTIVE): SubscriptionRecord => ({
  userId: USER_ID,
  state: { ...createInitialState(NOW_MS - 40 * DAY_MS, PlanInterval.MONTH), status },
  cardIssuerCode: null,
  cardNumberMasked: null,
  version,
});

/** findSubscription은 reads를 차례로, writeSubscription은 writes를 차례로 돌려주는 저장소 */
const createScriptedDeps = (reads: (SubscriptionRecord | null)[], writes: SubscriptionWriteResult[]) => {
  const writeCalls: SubscriptionWrite[] = [];
  const log = vi.fn();
  const store = {
    findSubscription: async () => reads.shift() ?? null,
    writeSubscription: async (write: SubscriptionWrite) => {
      writeCalls.push(write);

      return writes.shift() ?? SubscriptionWriteResult.CONFLICT;
    },
  } as Partial<BillingStorePort> as BillingStorePort;
  const deps = { store, now: () => NOW_MS, log } as Partial<BillingDeps> as BillingDeps;

  return { deps, writeCalls, log };
};

const cancelDecision = (record: SubscriptionRecord | null) =>
  record === null
    ? ({ kind: UpdateDecisionKind.SKIP } as const)
    : ({
        kind: UpdateDecisionKind.WRITE,
        content: { ...record, state: { ...record.state, status: SubscriptionStatus.CANCELED } },
      } as const);

describe('updateSubscription (REQUEST 모드 compare-and-set)', () => {
  it('APPLIED면 읽은 version을 기대값으로 한 번 쓰고 쓴 내용을 돌려준다', async () => {
    const { deps, writeCalls } = createScriptedDeps([createRecord(3)], [SubscriptionWriteResult.APPLIED]);
    const outcome = await updateSubscription(deps, USER_ID, cancelDecision);

    expect(outcome.kind).toBe(UpdateOutcomeKind.WRITTEN);
    expect(writeCalls).toHaveLength(1);
    expect(writeCalls[0]).toMatchObject({ expectedVersion: 3, mode: SubscriptionWriteMode.REQUEST });
  });

  it('CONFLICT면 다시 읽어 새 version으로 다시 판단한다', async () => {
    const decide = vi.fn(cancelDecision);
    const { deps, writeCalls } = createScriptedDeps(
      [createRecord(3), createRecord(4)],
      [SubscriptionWriteResult.CONFLICT, SubscriptionWriteResult.APPLIED],
    );

    expect((await updateSubscription(deps, USER_ID, decide)).kind).toBe(UpdateOutcomeKind.WRITTEN);
    expect(decide).toHaveBeenCalledTimes(2);
    expect(writeCalls.map((write) => write.expectedVersion)).toEqual([3, 4]);
  });

  it(`CONFLICT가 ${MAX_SUBSCRIPTION_WRITE_ATTEMPTS}번 계속되면 UNKNOWN`, async () => {
    const { deps, writeCalls, log } = createScriptedDeps(
      [createRecord(1), createRecord(2), createRecord(3), createRecord(4)],
      [],
    );
    const outcome = await updateSubscription(deps, USER_ID, cancelDecision);

    expect(outcome).toEqual({
      kind: UpdateOutcomeKind.STOPPED,
      result: { status: 500, body: { code: BillingErrorCode.UNKNOWN } },
    });
    expect(writeCalls).toHaveLength(MAX_SUBSCRIPTION_WRITE_ATTEMPTS);
    expect(log).toHaveBeenCalledWith('subscription_write_conflict');
  });

  it('LEASED면 다시 시도하지 않고 바로 UNKNOWN', async () => {
    const { deps, writeCalls, log } = createScriptedDeps([createRecord(1)], [SubscriptionWriteResult.LEASED]);

    expect((await updateSubscription(deps, USER_ID, cancelDecision)).kind).toBe(UpdateOutcomeKind.STOPPED);
    expect(writeCalls).toHaveLength(1);
    expect(log).toHaveBeenCalledWith('subscription_write_leased');
  });

  it('SKIP·STOP은 쓰지 않는다', async () => {
    const skipped = createScriptedDeps([null], []);

    expect((await updateSubscription(skipped.deps, USER_ID, cancelDecision)).kind).toBe(UpdateOutcomeKind.SKIPPED);

    const stopResult = { status: 409, body: { code: BillingErrorCode.NOT_SUBSCRIBED } };
    const stopped = createScriptedDeps([createRecord(1)], []);

    expect(
      await updateSubscription(stopped.deps, USER_ID, () => ({ kind: UpdateDecisionKind.STOP, result: stopResult })),
    ).toEqual({ kind: UpdateOutcomeKind.STOPPED, result: stopResult });
    expect([...skipped.writeCalls, ...stopped.writeCalls]).toHaveLength(0);
  });

  it('행이 없는데 WRITE를 고르면 조용히 성공하지 않고 던진다', async () => {
    const { deps } = createScriptedDeps([null], []);
    const content: SubscriptionContent = createRecord(1);

    await expect(
      updateSubscription(deps, USER_ID, () => ({ kind: UpdateDecisionKind.WRITE, content })),
    ).rejects.toThrow();
  });
});

describe('writeFirstSubscription (PAYMENT 모드 — 행 없음 또는 기대 version)', () => {
  const content: SubscriptionContent = {
    userId: USER_ID,
    state: createInitialState(NOW_MS, PlanInterval.MONTH),
    cardIssuerCode: '61',
    cardNumberMasked: null,
  };

  it('기대 version(없으면 null)으로 쓴다', async () => {
    const { deps, writeCalls } = createScriptedDeps([], [SubscriptionWriteResult.APPLIED]);

    expect(await writeFirstSubscription(deps, content, null)).toBe(true);
    expect(writeCalls[0]).toMatchObject({ expectedVersion: null, mode: SubscriptionWriteMode.PAYMENT });
  });

  it('충돌 뒤 다시 읽어 여전히 새 구독을 시작할 수 있으면(EXPIRED) 그 version으로 다시 쓴다', async () => {
    const { deps, writeCalls } = createScriptedDeps(
      [createRecord(5, SubscriptionStatus.EXPIRED)],
      [SubscriptionWriteResult.CONFLICT, SubscriptionWriteResult.APPLIED],
    );

    expect(await writeFirstSubscription(deps, content, 4)).toBe(true);
    expect(writeCalls.map((write) => write.expectedVersion)).toEqual([4, 5]);
  });

  it('충돌 뒤 다른 구독이 있으면(ACTIVE) 쓰지 않고 false', async () => {
    const { deps, writeCalls } = createScriptedDeps(
      [createRecord(5, SubscriptionStatus.ACTIVE)],
      [SubscriptionWriteResult.CONFLICT],
    );

    expect(await writeFirstSubscription(deps, content, null)).toBe(false);
    expect(writeCalls).toHaveLength(1);
  });

  it(`충돌이 ${MAX_SUBSCRIPTION_WRITE_ATTEMPTS}번 계속되면 false`, async () => {
    const { deps, writeCalls } = createScriptedDeps(
      [null, null, null],
      [SubscriptionWriteResult.CONFLICT, SubscriptionWriteResult.CONFLICT, SubscriptionWriteResult.CONFLICT],
    );

    expect(await writeFirstSubscription(deps, content, null)).toBe(false);
    expect(writeCalls).toHaveLength(MAX_SUBSCRIPTION_WRITE_ATTEMPTS);
  });
});
