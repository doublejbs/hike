import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { readBillingEnv, resolveServiceKey } from '../supabase/functions/_shared/BillingEnv.ts';
import { BillingStoreError } from '../supabase/functions/_shared/BillingStoreError.ts';
import { PaymentClaimResult } from '../supabase/functions/_shared/PaymentClaimResult.ts';
import { PaymentKind } from '../supabase/functions/_shared/PaymentKind.ts';
import { PaymentStatus } from '../supabase/functions/_shared/PaymentStatus.ts';
import { PlanInterval } from '../supabase/functions/_shared/PlanInterval.ts';
import { createInitialState } from '../supabase/functions/_shared/RenewalDecision.ts';
import { SubscriptionStatus } from '../supabase/functions/_shared/SubscriptionStatus.ts';
import { SubscriptionWriteMode } from '../supabase/functions/_shared/SubscriptionWriteMode.ts';
import { SubscriptionWriteResult } from '../supabase/functions/_shared/SubscriptionWriteResult.ts';
import { createSupabaseBillingStore } from '../supabase/functions/_shared/SupabaseBillingStore.ts';
import type { RpcFn } from '../supabase/functions/_shared/SupabaseBillingStore.ts';

const USER_ID = '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10';
const SUBSCRIPTION_ROW = {
  user_id: USER_ID,
  plan_interval: 'MONTH',
  status: 'ACTIVE',
  anchor_at: '2026-11-03T01:00:00+00:00',
  cycle_index: 0,
  current_period_start: '2026-11-03T01:00:00+00:00',
  current_period_end: '2026-12-03T01:00:00+00:00',
  next_charge_at: '2026-12-03T01:00:00+00:00',
  retry_count: 0,
  card_issuer_code: '61',
  card_number_masked: '43301234****123*',
  version: 4,
  renewal_lease: 'lease-uuid',
  updated_at: '2026-11-03T01:00:00+00:00',
};

const PAYMENT_ROW = {
  id: 'payment-uuid',
  user_id: USER_ID,
  order_id: 'rl_x_20261203_0',
  kind: 'RENEWAL',
  plan_interval: 'MONTH',
  amount: 4900,
  status: 'PENDING',
  created_at: '2026-12-03T01:00:00+00:00',
};

const createStore = (respond: (name: string, args: Record<string, unknown>) => unknown) => {
  const rpc = vi.fn<RpcFn>(async (name, args) => ({ data: respond(name, args), error: null }));

  return { store: createSupabaseBillingStore(rpc), rpc };
};

describe('SupabaseBillingStore', () => {
  it('구독 행(timestamptz 문자열)을 epoch ms 상태로 읽는다', async () => {
    const { store, rpc } = createStore(() => [SUBSCRIPTION_ROW]);
    const record = await store.findSubscription(USER_ID);

    expect(rpc).toHaveBeenCalledWith('ridgeline_billing_find_subscription', { p_user_id: USER_ID });
    expect(record).toEqual({
      userId: USER_ID,
      state: createInitialState(Date.parse('2026-11-03T01:00:00Z'), PlanInterval.MONTH),
      cardIssuerCode: '61',
      cardNumberMasked: '43301234****123*',
      version: 4,
    });
  });

  it('행이 없으면 null, 잘못된 행은 INVALID_ROW', async () => {
    expect(await createStore(() => []).store.findSubscription(USER_ID)).toBeNull();
    await expect(
      createStore(() => [{ ...SUBSCRIPTION_ROW, status: 'WHAT' }]).store.findSubscription(USER_ID),
    ).rejects.toMatchObject({ code: 'INVALID_ROW' });
  });

  it('구독 쓰기는 ISO 시각·기대 version·모드·점유 토큰을 넘기고 결과를 enum으로 읽는다', async () => {
    const { store, rpc } = createStore(() => 'CONFLICT');
    const state = { ...createInitialState(Date.parse('2026-11-03T01:00:00Z'), PlanInterval.YEAR), nextChargeAt: null };

    await expect(
      store.writeSubscription({
        content: { userId: USER_ID, state, cardIssuerCode: null, cardNumberMasked: null },
        expectedVersion: 4,
        mode: SubscriptionWriteMode.RENEWAL_LEASE,
        lease: 'lease-1',
      }),
    ).resolves.toBe(SubscriptionWriteResult.CONFLICT);
    expect(rpc).toHaveBeenCalledWith('ridgeline_billing_write_subscription', {
      p_user_id: USER_ID,
      p_plan_interval: 'YEAR',
      p_status: 'ACTIVE',
      p_anchor_at: '2026-11-03T01:00:00.000Z',
      p_cycle_index: 0,
      p_current_period_start: '2026-11-03T01:00:00.000Z',
      p_current_period_end: '2027-11-03T01:00:00.000Z',
      p_next_charge_at: null,
      p_retry_count: 0,
      p_card_issuer_code: null,
      p_card_number_masked: null,
      p_expected_version: 4,
      p_mode: 'RENEWAL_LEASE',
      p_lease: 'lease-1',
    });
  });

  it('행이 없을 때만 만드는 첫 쓰기는 기대 version null·점유 토큰 null', async () => {
    const { store, rpc } = createStore(() => 'APPLIED');
    const state = createInitialState(Date.parse('2026-11-03T01:00:00Z'), PlanInterval.MONTH);

    await store.writeSubscription({
      content: { userId: USER_ID, state, cardIssuerCode: '61', cardNumberMasked: null },
      expectedVersion: null,
      mode: SubscriptionWriteMode.PAYMENT,
    });
    expect(rpc).toHaveBeenCalledWith(
      'ridgeline_billing_write_subscription',
      expect.objectContaining({ p_expected_version: null, p_mode: 'PAYMENT', p_lease: null }),
    );
  });

  it('알 수 없는 쓰기 결과는 INVALID_ROW', async () => {
    const state = createInitialState(Date.parse('2026-11-03T01:00:00Z'), PlanInterval.MONTH);

    await expect(
      createStore(() => 'FORCED').store.writeSubscription({
        content: { userId: USER_ID, state, cardIssuerCode: null, cardNumberMasked: null },
        expectedVersion: 1,
        mode: SubscriptionWriteMode.REQUEST,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_ROW' });
  });

  it('첫 결제 선점: 주문번호·구독 version·이전 빌링키를 읽고, 거절이면 결과만', async () => {
    const claimed = createStore(() => [
      {
        claim_result: 'CLAIMED',
        claimed_order_id: 'rl_x_20261203_1',
        subscription_version: null,
        previous_billing_key: 'old_key',
      },
    ]);
    const request = {
      userId: USER_ID,
      customerKey: 'ck',
      orderIdPrefix: 'rl_x_20261203_',
      planInterval: PlanInterval.MONTH,
      amount: 4900,
    };

    expect(await claimed.store.claimFirstPayment(request)).toEqual({
      result: PaymentClaimResult.CLAIMED,
      orderId: 'rl_x_20261203_1',
      subscriptionVersion: null,
      previousBillingKey: 'old_key',
    });
    expect(claimed.rpc).toHaveBeenCalledWith('ridgeline_billing_claim_first_payment', {
      p_user_id: USER_ID,
      p_customer_key: 'ck',
      p_order_prefix: 'rl_x_20261203_',
      p_plan_interval: 'MONTH',
      p_amount: 4900,
    });

    const rejected = createStore(() => [{ claim_result: 'ALREADY_SUBSCRIBED', claimed_order_id: null }]);

    expect(await rejected.store.claimFirstPayment(request)).toEqual({ result: PaymentClaimResult.ALREADY_SUBSCRIBED });
  });

  it('갱신 선점은 점유 토큰을 넘긴다', async () => {
    const { store, rpc } = createStore(() => [{ claim_result: 'LEASE_LOST', claimed_order_id: null }]);

    expect(
      await store.claimRenewalPayment({
        userId: USER_ID,
        lease: 'lease-1',
        orderIdPrefix: 'rl_x_20261203_',
        planInterval: PlanInterval.YEAR,
        amount: 49000,
      }),
    ).toEqual({ result: PaymentClaimResult.LEASE_LOST });
    expect(rpc).toHaveBeenCalledWith('ridgeline_billing_claim_renewal_payment', {
      p_user_id: USER_ID,
      p_lease: 'lease-1',
      p_order_prefix: 'rl_x_20261203_',
      p_plan_interval: 'YEAR',
      p_amount: 49000,
    });
  });

  it('RPC 오류는 code만 담은 BillingStoreError', async () => {
    const rpc: RpcFn = async () => ({ data: null, error: { code: '42501' } });
    const store = createSupabaseBillingStore(rpc);
    const failure = await store.findCustomer(USER_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(BillingStoreError);
    expect(failure).toMatchObject({ code: '42501', message: 'BILLING_STORE_ERROR' });
  });

  it('점유 결과에 토큰·고객 키·빌링키를 함께 읽는다', async () => {
    const { store, rpc } = createStore(() => [{ ...SUBSCRIPTION_ROW, customer_key: 'ck', billing_key: null }]);
    const [candidate] = await store.claimRenewals(50, 10 * 60 * 1000);

    expect(rpc).toHaveBeenCalledWith('ridgeline_billing_claim_renewals', { p_limit: 50, p_lease_seconds: 600 });
    expect(candidate).toMatchObject({ lease: 'lease-uuid', customerKey: 'ck', billingKey: null });
    expect(candidate?.subscription.state.status).toBe(SubscriptionStatus.ACTIVE);
  });

  it('결제 행을 읽고, 승인 시각은 해석할 수 있을 때만 넘긴다', async () => {
    const { store, rpc } = createStore((name) =>
      name === 'ridgeline_billing_settle_payment' ? 'payment-uuid' : [PAYMENT_ROW],
    );

    expect(await store.findPendingPayment(USER_ID)).toEqual({
      id: 'payment-uuid',
      userId: USER_ID,
      orderId: 'rl_x_20261203_0',
      kind: PaymentKind.RENEWAL,
      planInterval: PlanInterval.MONTH,
      amount: 4900,
      status: PaymentStatus.PENDING,
      createdAt: Date.parse('2026-12-03T01:00:00Z'),
    });

    expect(
      await store.settlePayment('rl_x_20261203_0', {
        status: PaymentStatus.NEEDS_REVIEW,
        paymentKey: 'pk',
        approvedAt: 'garbage',
        receiptUrl: null,
        failureCode: 'AMOUNT_MISMATCH',
      }),
    ).toBe('payment-uuid');
    expect(rpc).toHaveBeenLastCalledWith('ridgeline_billing_settle_payment', expect.objectContaining({ p_approved_at: null }));
  });
});

describe('BillingEnv', () => {
  const reader = (values: Record<string, string>) => (name: string) => values[name];

  it('SUPABASE_SECRET_KEYS(JSON)의 default를 먼저 쓴다', () => {
    expect(
      resolveServiceKey(
        reader({ SUPABASE_SECRET_KEYS: '{"other":"k2","default":"k1"}', SUPABASE_SERVICE_ROLE_KEY: 'legacy' }),
      ),
    ).toBe('k1');
    expect(resolveServiceKey(reader({ SUPABASE_SECRET_KEYS: '{"other":"k2"}' }))).toBe('k2');
  });

  it('새 키가 없거나 JSON이 아니면 SUPABASE_SERVICE_ROLE_KEY', () => {
    expect(resolveServiceKey(reader({ SUPABASE_SERVICE_ROLE_KEY: 'legacy' }))).toBe('legacy');
    expect(resolveServiceKey(reader({ SUPABASE_SECRET_KEYS: 'not-json', SUPABASE_SERVICE_ROLE_KEY: 'legacy' }))).toBe('legacy');
    expect(resolveServiceKey(reader({}))).toBe('');
  });

  it('비밀을 읽고 없는 값은 빈 문자열', () => {
    expect(
      readBillingEnv(
        reader({
          SUPABASE_URL: ' https://p.test ',
          PORTONE_API_SECRET: 'fake-secret',
          PORTONE_STORE_ID: ' store-11111111-2222-3333-4444-555555555555 ',
          PORTONE_WEBHOOK_SECRET: 'whsec_ZmFrZQ==',
        }),
      ),
    ).toEqual({
      supabaseUrl: 'https://p.test',
      serviceKey: '',
      portOneApiSecret: 'fake-secret',
      portOneStoreId: 'store-11111111-2222-3333-4444-555555555555',
      portOneAllowTestChannel: false,
      webhookSecret: 'whsec_ZmFrZQ==',
      cronSecret: '',
      allowedOrigins: '',
    });
  });

  it('PORTONE_ALLOW_TEST_CHANNEL은 정확히 `true`일 때만 켠다 (기본 꺼짐)', () => {
    const readAllow = (value?: string) =>
      readBillingEnv(reader(value === undefined ? {} : { PORTONE_ALLOW_TEST_CHANNEL: value })).portOneAllowTestChannel;

    expect(readAllow('true')).toBe(true);

    for (const value of [undefined, '', 'TRUE', 'True', '1', 'yes', ' true', 'true ', 'false']) {
      expect(readAllow(value), String(value)).toBe(false);
    }
  });
});

describe('0002_Subscription.sql (정적 검사 — 로컬 Postgres 없이 지킬 규칙)', () => {
  const sql = readFileSync(resolve('supabase/migrations/0002_Subscription.sql'), 'utf8');
  const functionBlocks = sql.split(/create or replace function /).slice(1);

  it('모든 함수는 search_path를 비운다', () => {
    expect(functionBlocks.length).toBeGreaterThan(10);

    for (const block of functionBlocks) {
      expect(block.slice(0, block.indexOf('as $$')), block.slice(0, 60)).toContain("set search_path = ''");
    }
  });

  it('security definer는 ridgeline_is_subscriber 하나뿐이고 남의 uid는 false', () => {
    const definers = functionBlocks.filter((block) => block.slice(0, block.indexOf('as $$')).includes('security definer'));

    expect(definers.map((block) => block.slice(0, block.indexOf('(')))).toEqual(['public.ridgeline_is_subscriber']);
    expect(definers[0]).toContain('target = (select auth.uid()) or (select auth.uid()) is null');
  });

  it('RPC는 anon·authenticated에서 회수하고 service_role에만 준다', () => {
    const rpcNames = [...sql.matchAll(/create or replace function (public\.ridgeline_billing_\w+)/g)].map((match) => match[1]);
    const revokeBlock = sql.slice(sql.indexOf('revoke all on function\n  public.ridgeline_billing_'));
    const grantBlock = revokeBlock.slice(revokeBlock.indexOf('grant execute'));

    expect(rpcNames.length).toBe(14);

    for (const name of rpcNames) {
      expect(revokeBlock).toContain(`${name}(`);
      expect(grantBlock).toContain(`${name}(`);
    }

    expect(revokeBlock).toContain('from public, anon, authenticated;');
    expect(grantBlock.trimEnd().endsWith('to service_role;')).toBe(true);
  });

  it('구독·결제는 authenticated에 select만, private 스키마는 service_role만', () => {
    expect(sql).toContain('grant select on table public.subscriptions, public.payments to authenticated;');
    expect(sql).not.toMatch(/grant [^;]*(insert|update|delete)[^;]* to authenticated/);
    expect(sql).toContain('revoke all on schema private from anon, authenticated;');
    expect(sql).toContain('grant usage on schema private to service_role;');
  });

  it('계획 한도: 구독자 200 아니면 3, insert 트리거만, 기존 오류 형식', () => {
    expect(sql).toContain('case when public.ridgeline_is_subscriber(new.user_id) then 200 else 3 end');
    expect(sql).toContain('before insert on public.plans');
    expect(sql).toContain("message = 'RIDGELINE_LIMIT_EXCEEDED'");
    expect(sql).toContain("errcode = 'P0001'");
  });

  it('계정당 PENDING 하나, 점유는 for update skip locked', () => {
    expect(sql).toContain("create unique index if not exists payments_one_pending_per_user on public.payments (user_id)\n  where status = 'PENDING';");
    expect(sql).toContain('for update of s skip locked');
  });

  it('갱신 점유는 첫 결제 PENDING이 있는 계정을 고르지 않는다 (재구독 확정 중 새 빌링키 보호)', () => {
    const block = functionBlocks.find((item) => item.startsWith('public.ridgeline_billing_claim_renewals(')) ?? '';

    expect(block).toContain("where p.user_id = s.user_id and p.status = 'PENDING' and p.kind = 'FIRST'");
  });

  it('구독 행에 version, 쓰기 RPC는 기대 version을 받고 강제(FORCE) 모드가 없다', () => {
    expect(sql).toContain('version integer not null default 0,');
    expect(sql).toContain('alter table public.subscriptions add column if not exists version integer not null default 0;');
    expect(sql).toContain('p_expected_version integer,');
    expect(sql).toContain('version = s.version + 1,');
    expect(sql).not.toContain('FORCE');
  });

  it('구독자 판정 유예: ACTIVE 3시간, CANCELED 없음, PAST_DUE 4일', () => {
    expect(sql).toContain("(s.status = 'ACTIVE' and pg_catalog.now() < s.current_period_end + interval '3 hours')");
    expect(sql).toContain("(s.status = 'CANCELED' and pg_catalog.now() < s.current_period_end)");
    expect(sql).toContain("(s.status = 'PAST_DUE' and pg_catalog.now() < s.current_period_end + interval '4 days')");
  });

  it('선점 RPC는 둘 다 같은 계정 단위 잠금을 먼저 건다', () => {
    const lock =
      "perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ridgeline.billing:' || p_user_id::text, 0));";

    for (const name of ['claim_first_payment', 'claim_renewal_payment']) {
      const block = functionBlocks.find((item) => item.startsWith(`public.ridgeline_billing_${name}(`)) ?? '';
      const body = block.slice(block.indexOf('begin'));

      expect(body.trimStart().startsWith(`begin\n  ${lock}`), name).toBe(true);
    }
  });

  it('결제 기록: NEEDS_REVIEW 상태, 계정 삭제 시 user_id null로 보관', () => {
    expect(sql).toContain("check (status in ('PENDING', 'DONE', 'FAILED', 'NEEDS_REVIEW'))");
    expect(sql).toContain('foreign key (user_id) references auth.users (id) on delete set null;');
    expect(sql).toContain('alter table public.payments alter column user_id drop not null;');
  });

  it('pg_cron 등록·비밀 값은 마이그레이션에 없다', () => {
    expect(sql).not.toMatch(/cron\.schedule|vault\.create_secret|net\.http_post/);
  });
});
