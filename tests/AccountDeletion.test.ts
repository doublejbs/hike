import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { deleteAccount } from '../supabase/functions/_shared/AccountDeletion.ts';
import type { BillingDeps } from '../supabase/functions/_shared/BillingDeps.ts';
import { BillingErrorCode } from '../supabase/functions/_shared/BillingErrorCode.ts';
import { BillingFunctionName } from '../supabase/functions/_shared/BillingFunctionName.ts';
import { PaymentKind } from '../supabase/functions/_shared/PaymentKind.ts';
import { PaymentStatus } from '../supabase/functions/_shared/PaymentStatus.ts';
import { PlanInterval } from '../supabase/functions/_shared/PlanInterval.ts';
import type { PaymentProviderClient } from '../supabase/functions/_shared/PortOneApiClient.ts';
import { BillingErrorCode as ClientBillingErrorCode } from '@shared/billing/BillingErrorCode';
import { BillingFunction } from '@renderer/cloud/BillingFunction';
import { describeAccountDeleteError } from '@renderer/cloud/AccountDeleteMessage';
import { createMemoryStore } from './BillingMemoryStore.ts';

const USER_ID = '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10';
const CUSTOMER_KEY = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const BILLING_KEY = 'fake_billing_key';
const NOW_MS = Date.parse('2026-12-11T01:00:00Z');

let memory = createMemoryStore(() => NOW_MS);
let removedKeys: string[] = [];
let removeOk = true;
let deps: BillingDeps;

const payments: PaymentProviderClient = {
  verifyBillingKey: async () => ({ ok: false, code: 'UNUSED', httpStatus: null }),
  chargeBilling: async () => ({ ok: false, code: 'UNUSED', httpStatus: null, approvedPayment: null, reviewReason: null }),
  findPaymentByOrderId: async () => ({ ok: true, payment: null }),
  deleteBillingKey: async (billingKey) => {
    removedKeys.push(billingKey);

    return removeOk ? { ok: true } : { ok: false, code: 'PORTONE_DOWN' };
  },
} as PaymentProviderClient;

beforeEach(() => {
  memory = createMemoryStore(() => NOW_MS);
  removedKeys = [];
  removeOk = true;
  deps = {
    store: memory.store,
    payments,
    isProviderConfigured: true,
    now: () => NOW_MS,
    createUuid: () => CUSTOMER_KEY,
    log: () => undefined,
  };
});

describe('account-delete', () => {
  it('빌링키를 포트원에서 지운 뒤 계정을 지운다', async () => {
    memory.customers.set(USER_ID, { customerKey: CUSTOMER_KEY, billingKey: BILLING_KEY });

    const result = await deleteAccount(deps, USER_ID);

    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ok: true });
    expect(removedKeys).toEqual([BILLING_KEY]);
    expect(memory.deletedUsers.has(USER_ID)).toBe(true);
    expect(memory.customers.has(USER_ID)).toBe(false);
  });

  it('빌링키 삭제가 실패해도 계정은 지운다 (구독 행이 함께 지워져 더 청구하지 않는다)', async () => {
    memory.customers.set(USER_ID, { customerKey: CUSTOMER_KEY, billingKey: BILLING_KEY });
    removeOk = false;

    const result = await deleteAccount(deps, USER_ID);

    expect(result.status).toBe(200);
    expect(memory.deletedUsers.has(USER_ID)).toBe(true);
  });

  it('구독 이력이 없으면 포트원을 부르지 않고 지운다', async () => {
    const result = await deleteAccount(deps, USER_ID);

    expect(result.status).toBe(200);
    expect(removedKeys).toEqual([]);
    expect(memory.deletedUsers.has(USER_ID)).toBe(true);
  });

  it('결과 확인 전 결제가 있으면 지우지 않고 UNKNOWN', async () => {
    memory.customers.set(USER_ID, { customerKey: CUSTOMER_KEY, billingKey: BILLING_KEY });
    memory.payments.push({
      id: 'pending-1',
      userId: USER_ID,
      orderId: 'order-1',
      kind: PaymentKind.FIRST,
      planInterval: PlanInterval.MONTH,
      amount: 1000,
      status: PaymentStatus.PENDING,
      createdAt: NOW_MS,
      settlement: null,
    });

    const result = await deleteAccount(deps, USER_ID);

    expect(result.body).toEqual({ code: BillingErrorCode.UNKNOWN });
    expect(removedKeys).toEqual([]);
    expect(memory.deletedUsers.has(USER_ID)).toBe(false);
  });

  it('클라이언트가 부르는 함수 이름이 서버와 같다', () => {
    expect(BillingFunction.ACCOUNT_DELETE).toBe(BillingFunctionName.ACCOUNT_DELETE);
  });
});

describe('describeAccountDeleteError', () => {
  it('네트워크·로그인 만료·그 밖을 구분한다', () => {
    expect(describeAccountDeleteError(ClientBillingErrorCode.NETWORK)).toContain('인터넷');
    expect(describeAccountDeleteError(ClientBillingErrorCode.UNAUTHORIZED)).toContain('다시 로그인');
    expect(describeAccountDeleteError(ClientBillingErrorCode.UNKNOWN)).toContain('잠시 뒤');
  });
});

describe('0007_AccountDeletion.sql', () => {
  const sql = readFileSync(resolve('supabase/migrations/0007_AccountDeletion.sql'), 'utf8');

  it('service_role만 부를 수 있는 security definer 함수로 auth.users를 지운다', () => {
    expect(sql).toMatch(/security definer\s+set search_path = ''/);
    expect(sql).toContain('delete from auth.users where id = p_user_id');
    expect(sql).toContain('revoke all on function public.ridgeline_delete_account(uuid) from public, anon, authenticated');
    expect(sql).toContain('grant execute on function public.ridgeline_delete_account(uuid) to service_role');
  });

  it('함수 설정에 account-delete가 있다 (함수 안에서 JWT 검증)', () => {
    expect(readFileSync(resolve('supabase/config.toml'), 'utf8')).toContain('[functions.account-delete]');
  });
});
