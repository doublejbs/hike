-- Ridgeline 구독 결제 스키마 (F14. 구독 결제 — 토스페이먼츠 자동결제)
--
-- - public.subscriptions: 계정당 구독 한 행. 클라이언트(authenticated)는 본인 행 select만 한다.
-- - public.payments: 청구 기록(첫 결제·갱신). 본인 행 select만. 계정을 지워도 기록은 남긴다(user_id → null).
-- - private.billing_customers: 계정별 customerKey·빌링키. private 스키마, anon·authenticated는 접근 불가.
--   빌링키는 클라이언트에 절대 내려보내지 않는다.
-- - 쓰기는 모두 Edge Function이 service_role로, 아래 service_role 전용 RPC(public.ridgeline_billing_*)를 통해서만 한다.
--   (private 스키마는 Data API에 노출되지 않으므로 RPC가 유일한 경로다.)
-- - 구독 행의 모든 쓰기는 compare-and-set: 읽은 시점의 version이 그대로일 때만 반영하고 version을 1 올린다.
-- - 결제 선점(PENDING)은 계정 단위 잠금 안에서 "새 구독 허용 조건"·"진행 중 결제 없음" 확인과 한 트랜잭션으로 한다.
-- - 계획(plans) 개수 제한을 구독 여부에 따라 바꾼다: 구독자 200, 아니면 3.
-- - pg_cron 작업 등록은 비밀 값이 필요해 여기 넣지 않는다 (docs/ServerSetup.md 9절).
-- - 0001_Init.sql 뒤에 적용한다. 여러 번 실행해도 같은 결과가 되도록 멱등하게 작성했다.
--   주의: 0001을 다시 실행하면 plans_row_limit 트리거가 200 고정으로 돌아가므로 이 파일도 다시 실행한다.

-- ---------------------------------------------------------------------------
-- 테이블: 구독
-- ---------------------------------------------------------------------------
-- 시각 열은 모두 Edge Function이 계산한 값을 쓴다(RenewalDecision·BillingPeriod — anchor 기준 KST 달력).
-- version: 쓰기마다 1 오른다. 쓰는 쪽은 읽은 version을 기대값으로 넘기고, 다르면 다시 읽어 판단한다.
-- renewal_lease·renewal_lease_until: 갱신 스케줄러의 점유 표시. 함수 실행이 끝난 뒤에도 다른 실행이 같은 행을
-- 다시 잡아 이중 청구하지 않도록, for update skip locked로 고른 행에 토큰과 만료 시각을 적어 둔다.
-- 점유 중에는 사용자 요청(해지·재개)·웹훅의 쓰기를 받지 않는다(청구 결과를 덮어쓰지 않게).

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan_interval text not null,
  status text not null,
  anchor_at timestamptz not null,
  cycle_index integer not null default 0,
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  next_charge_at timestamptz,
  retry_count integer not null default 0,
  card_issuer_code text,
  card_number_masked text,
  version integer not null default 0,
  renewal_lease uuid,
  renewal_lease_until timestamptz,
  updated_at timestamptz not null default now(),
  constraint subscriptions_plan_interval_check check (plan_interval in ('MONTH', 'YEAR')),
  constraint subscriptions_status_check check (status in ('ACTIVE', 'CANCELED', 'PAST_DUE', 'EXPIRED')),
  constraint subscriptions_cycle_index_check check (cycle_index >= 0),
  constraint subscriptions_retry_count_check check (retry_count >= 0),
  constraint subscriptions_period_check check (current_period_end >= current_period_start),
  constraint subscriptions_card_issuer_code_length check (char_length(card_issuer_code) <= 200),
  constraint subscriptions_card_number_masked_length check (char_length(card_number_masked) <= 200)
);

-- 이 파일의 이전 판을 이미 적용한 DB를 위한 보정
alter table public.subscriptions add column if not exists version integer not null default 0;

-- 갱신 대상 찾기 (청구 시각·기간 끝)
create index if not exists subscriptions_next_charge_at_idx on public.subscriptions (next_charge_at)
  where status in ('ACTIVE', 'PAST_DUE');
create index if not exists subscriptions_canceled_period_end_idx on public.subscriptions (current_period_end)
  where status = 'CANCELED';

-- ---------------------------------------------------------------------------
-- 테이블: 결제
-- ---------------------------------------------------------------------------
-- - order_id 유일: 같은 주문을 두 번 청구하지 않는다.
-- - payments_one_pending_per_user(부분 유일 인덱스): 계정당 PENDING은 하나뿐이다(선점 RPC의 잠금에 더한 이중 장치).
--   승인 응답을 못 받은 PENDING이 남아 있으면 갱신 스케줄러가 orderId로 조회해 닫기 전까지 새 청구를 막는다.
-- - kind·plan_interval: PENDING이 남았을 때 결과를 어디에 반영할지(첫 결제면 구독 생성, 갱신이면 다음 주기) 정한다.
-- - status NEEDS_REVIEW: 승인은 났지만 구독에 반영할 수 없는 결제(금액 불일치, 구독이 이미 끝남·해지됨, 주기 불일치).
--   자동 환불하지 않고 운영자가 확인한다.
-- - user_id는 계정 삭제 시 null로 둔다(on delete set null): 전자상거래법상 대금결제 기록 보관.
--   null이 된 행은 RLS(auth.uid() = user_id)로 누구에게도 보이지 않는다.

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  order_id text not null,
  kind text not null,
  plan_interval text not null,
  amount integer not null,
  status text not null default 'PENDING',
  payment_key text,
  approved_at timestamptz,
  receipt_url text,
  failure_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payments_order_id_key unique (order_id),
  constraint payments_order_id_format check (order_id ~ '^[A-Za-z0-9_=-]{6,64}$'),
  constraint payments_kind_check check (kind in ('FIRST', 'RENEWAL')),
  constraint payments_plan_interval_check check (plan_interval in ('MONTH', 'YEAR')),
  constraint payments_amount_check check (amount > 0),
  constraint payments_payment_key_length check (char_length(payment_key) <= 200),
  constraint payments_receipt_url_length check (char_length(receipt_url) <= 2048),
  constraint payments_failure_code_length check (char_length(failure_code) <= 100)
);

-- user_id 외래 키·상태 check는 이전 판(not null·cascade, NEEDS_REVIEW 없음)을 적용한 DB도 같은 결과가 되게 다시 건다
alter table public.payments alter column user_id drop not null;
alter table public.payments drop constraint if exists payments_user_id_fkey;
alter table public.payments
  add constraint payments_user_id_fkey foreign key (user_id) references auth.users (id) on delete set null;
alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments
  add constraint payments_status_check check (status in ('PENDING', 'DONE', 'FAILED', 'NEEDS_REVIEW'));

create unique index if not exists payments_one_pending_per_user on public.payments (user_id)
  where status = 'PENDING';
create index if not exists payments_user_created_at_idx on public.payments (user_id, created_at desc);
create index if not exists payments_pending_created_at_idx on public.payments (created_at)
  where status = 'PENDING';
create index if not exists payments_needs_review_created_at_idx on public.payments (created_at)
  where status = 'NEEDS_REVIEW';

-- ---------------------------------------------------------------------------
-- 테이블: 결제 고객 (private 스키마)
-- ---------------------------------------------------------------------------
-- private 스키마는 Data API(PostgREST)의 노출 스키마에 넣지 않는다. anon·authenticated에는 스키마 usage도 주지 않는다.

create schema if not exists private;

revoke all on schema private from public;
revoke all on schema private from anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.billing_customers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  customer_key text not null,
  billing_key text,
  updated_at timestamptz not null default now(),
  constraint billing_customers_customer_key_key unique (customer_key),
  constraint billing_customers_customer_key_format check (customer_key ~ '^[A-Za-z0-9_=.@-]{22,50}$'),
  constraint billing_customers_billing_key_length check (char_length(billing_key) between 1 and 200)
);

-- 웹훅(BILLING_DELETED)이 빌링키로 계정을 찾는다
create unique index if not exists billing_customers_billing_key_idx on private.billing_customers (billing_key)
  where billing_key is not null;

-- ---------------------------------------------------------------------------
-- 권한: anon 차단, authenticated는 본인 구독·결제 select만, private는 service_role만
-- ---------------------------------------------------------------------------
-- Supabase는 public 스키마의 새 테이블에 anon·authenticated 권한을 기본으로 주므로(default privileges) 명시적으로 회수한다.
-- RLS가 켜져 있어도 insert·update·delete 권한 자체를 주지 않아 정책 실수로 열리는 일이 없게 한다.
-- service_role은 RLS를 우회(BYPASSRLS)한다.

revoke all on table public.subscriptions, public.payments from public;
revoke all on table public.subscriptions, public.payments from anon, authenticated;
grant select on table public.subscriptions, public.payments to authenticated;
grant select, insert, update, delete on table public.subscriptions, public.payments to service_role;

revoke all on table private.billing_customers from public;
revoke all on table private.billing_customers from anon, authenticated;
grant select, insert, update, delete on table private.billing_customers to service_role;

alter table public.subscriptions enable row level security;
alter table public.payments enable row level security;
-- 정책 없음: service_role 외에는 아무도 읽고 쓰지 못한다 (권한 회수에 더한 이중 장치)
alter table private.billing_customers enable row level security;

drop policy if exists subscriptions_select_own on public.subscriptions;
create policy subscriptions_select_own on public.subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists payments_select_own on public.payments;
create policy payments_select_own on public.payments for select to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 구독자 판정
-- ---------------------------------------------------------------------------
-- 클라이언트 resolveEntitlement·서버 isSubscriberState(RenewalDecision.ts)와 같은 규칙:
-- ACTIVE는 now() < current_period_end + 3시간(갱신 반영 여유), CANCELED는 now() < current_period_end(유예 없음),
-- PAST_DUE는 now() < current_period_end + 4일(재시도 3회가 모두 유예 안에서 끝남).
--
-- 다른 사람의 구독 여부를 알아낼 수 없게 하는 방법과 근거:
-- - plans_row_limit 트리거 함수는 0001과 같이 security invoker라 authenticated 권한으로 실행된다.
--   트리거 안에서 이 함수를 부르려면 authenticated에 execute 권한이 있어야 한다.
-- - 대신 security definer(RLS를 우회해 subscriptions를 읽음)인 이 함수는 호출자의 JWT 주체(auth.uid())와
--   target이 다르면 무조건 false를 돌려준다. 그래서 authenticated가 /rpc로 직접 불러도 본인 것만 알 수 있다
--   (본인 행은 원래 RLS로 select할 수 있으므로 새로 드러나는 정보가 없다).
-- - auth.uid()가 null인 경우(service_role 요청, SQL Editor 등 JWT 주체가 없는 서버 쪽 호출)만 아무 target이나 판정한다.
--   anon에는 execute를 주지 않는다.
-- - 트리거에서 남의 user_id로 insert를 시도하면(RLS with check는 BEFORE 트리거 뒤에 검사된다) 이 함수는 false,
--   트리거의 개수 세기는 security invoker라 RLS로 본인 행만 보여 0이 되므로 한도 오류가 나지 않고 RLS 위반으로 끝난다.
--   즉 오류 종류로도 남의 구독·계획 수를 추측할 수 없다.
-- - search_path는 비우고 이름은 모두 스키마로 한정한다 (now()·interval은 항상 검색되는 pg_catalog).

create or replace function public.ridgeline_is_subscriber(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (target = (select auth.uid()) or (select auth.uid()) is null)
    and exists (
      select 1
      from public.subscriptions as s
      where s.user_id = target
        and (
          (s.status = 'ACTIVE' and pg_catalog.now() < s.current_period_end + interval '3 hours')
          or (s.status = 'CANCELED' and pg_catalog.now() < s.current_period_end)
          or (s.status = 'PAST_DUE' and pg_catalog.now() < s.current_period_end + interval '4 days')
        )
    );
$$;

revoke all on function public.ridgeline_is_subscriber(uuid) from public;
revoke all on function public.ridgeline_is_subscriber(uuid) from anon;
grant execute on function public.ridgeline_is_subscriber(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 계획 개수 제한: 구독자 200, 아니면 3
-- ---------------------------------------------------------------------------
-- 0001의 ridgeline_enforce_row_limit(인자로 한도를 받는 공용 함수)은 즐겨찾기가 계속 쓰므로 그대로 두고,
-- 계획 전용 함수를 둔다. 동작은 0001과 같다:
-- - BEFORE INSERT 트리거만 건다 → update·delete는 한도와 상관없이 된다(무료 계정이 3개를 넘게 갖고 있어도 읽기·수정·삭제 가능).
-- - upsert(insert ... on conflict do update)에서도 BEFORE INSERT가 실행되지만, 같은 키의 행이 이미 있으면
--   결과가 update라 개수가 늘지 않으므로 통과시킨다.
-- - 같은 계정의 동시 insert가 한도를 함께 넘지 않도록 0001과 같은 키로 계정·테이블 단위 advisory 잠금을 건다.
-- - security invoker: 호출자 권한(RLS 포함)으로 본인 행만 센다. search_path는 비우고 이름은 스키마로 한정한다.
-- - 오류: SQLSTATE P0001, 메시지 'RIDGELINE_LIMIT_EXCEEDED', detail 'plans' (0001과 같음).

create or replace function public.ridgeline_enforce_plan_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  max_rows integer;
  key_exists boolean;
  row_count bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(tg_table_schema || '.' || tg_table_name || ':' || new.user_id::text, 0)
  );

  select exists (
    select 1 from public.plans as p where p.user_id = new.user_id and p.id = new.id
  ) into key_exists;

  if key_exists then
    return new;
  end if;

  max_rows := case when public.ridgeline_is_subscriber(new.user_id) then 200 else 3 end;

  select count(*) into row_count from public.plans as p where p.user_id = new.user_id;

  if row_count >= max_rows then
    raise exception using
      errcode = 'P0001',
      message = 'RIDGELINE_LIMIT_EXCEEDED',
      detail = tg_table_name;
  end if;

  return new;
end;
$$;

revoke all on function public.ridgeline_enforce_plan_limit() from public;
revoke all on function public.ridgeline_enforce_plan_limit() from anon, authenticated;

drop trigger if exists plans_row_limit on public.plans;
create trigger plans_row_limit
  before insert on public.plans
  for each row execute function public.ridgeline_enforce_plan_limit();

-- ---------------------------------------------------------------------------
-- service_role 전용 RPC (Edge Function: supabase/functions/_shared/SupabaseBillingStore.ts)
-- ---------------------------------------------------------------------------
-- - 모두 security invoker: service_role 권한으로 실행된다(RLS 우회는 service_role 자체의 속성).
-- - execute는 service_role에만 준다. Supabase는 public 스키마의 새 함수에 anon·authenticated execute를
--   기본으로 주므로(default privileges) 함수마다 명시적으로 회수한다.
-- - search_path는 비우고 이름은 모두 스키마로 한정한다.
-- - 결제 선점 RPC 두 개는 같은 계정 단위 advisory 잠금('ridgeline.billing:<user_id>')을 트랜잭션 끝까지 잡는다.

-- 이 파일의 이전 판에 있던 RPC (인자가 바뀌었거나 다른 RPC로 대체됨)
drop function if exists public.ridgeline_billing_save_subscription(
  uuid, text, text, timestamptz, integer, timestamptz, timestamptz, timestamptz, integer, text, text, text, uuid
);
drop function if exists public.ridgeline_billing_count_orders(text);
drop function if exists public.ridgeline_billing_insert_pending_payment(uuid, text, text, text, integer);
-- 반환 형식이 바뀐 RPC (create or replace로는 반환 형식을 바꿀 수 없다)
drop function if exists public.ridgeline_billing_settle_payment(text, text, text, timestamptz, text, text);
drop function if exists public.ridgeline_billing_claim_renewals(integer, integer);

-- 구독 한 행 (없으면 빈 결과)
create or replace function public.ridgeline_billing_find_subscription(p_user_id uuid)
returns setof public.subscriptions
language sql
stable
security invoker
set search_path = ''
as $$
  select * from public.subscriptions as s where s.user_id = p_user_id;
$$;

-- 구독 쓰기 (compare-and-set). 결과: 'APPLIED' | 'CONFLICT'(버전·점유 토큰 불일치, 행 없음·이미 있음) | 'LEASED'.
-- - p_expected_version null: 행이 없을 때만 만든다(PAYMENT 모드만). version 1.
-- - p_expected_version 값: 그 버전일 때만 반영하고 version + 1.
-- p_mode:
-- - RENEWAL_LEASE: 갱신 스케줄러. 자기 점유 토큰(p_lease)이 그대로일 때만 쓰고 점유를 푼다. 카드 열은 null이면 기존 값 유지.
-- - REQUEST: 해지·재개·웹훅. 갱신 스케줄러가 점유 중이면(만료 전) 'LEASED'. 점유 표시는 건드리지 않는다. 카드 열 유지.
-- - PAYMENT: 첫 결제 결과 반영. 점유와 상관없이 쓰고 점유를 푼다(점유 중이던 갱신 실행의 쓰기는 토큰 불일치로 실패한다).
create or replace function public.ridgeline_billing_write_subscription(
  p_user_id uuid,
  p_plan_interval text,
  p_status text,
  p_anchor_at timestamptz,
  p_cycle_index integer,
  p_current_period_start timestamptz,
  p_current_period_end timestamptz,
  p_next_charge_at timestamptz,
  p_retry_count integer,
  p_card_issuer_code text,
  p_card_number_masked text,
  p_expected_version integer,
  p_mode text,
  p_lease uuid
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_version integer;
  current_lease uuid;
  current_lease_until timestamptz;
begin
  if p_mode is null or p_mode not in ('RENEWAL_LEASE', 'REQUEST', 'PAYMENT') then
    raise exception using errcode = '22023', message = 'INVALID_WRITE_MODE';
  end if;

  if p_expected_version is null then
    if p_mode <> 'PAYMENT' then
      raise exception using errcode = '22023', message = 'INVALID_WRITE_MODE';
    end if;

    insert into public.subscriptions (
      user_id, plan_interval, status, anchor_at, cycle_index, current_period_start, current_period_end,
      next_charge_at, retry_count, card_issuer_code, card_number_masked, version, updated_at
    ) values (
      p_user_id, p_plan_interval, p_status, p_anchor_at, p_cycle_index, p_current_period_start, p_current_period_end,
      p_next_charge_at, p_retry_count, p_card_issuer_code, p_card_number_masked, 1, pg_catalog.now()
    )
    on conflict (user_id) do nothing;

    return case when found then 'APPLIED' else 'CONFLICT' end;
  end if;

  select s.version, s.renewal_lease, s.renewal_lease_until
  into current_version, current_lease, current_lease_until
  from public.subscriptions as s
  where s.user_id = p_user_id
  for update;

  if not found or current_version <> p_expected_version then
    return 'CONFLICT';
  end if;

  if p_mode = 'RENEWAL_LEASE' and (p_lease is null or current_lease is distinct from p_lease) then
    return 'CONFLICT';
  end if;

  if p_mode = 'REQUEST' and current_lease_until is not null and current_lease_until > pg_catalog.now() then
    return 'LEASED';
  end if;

  update public.subscriptions as s set
    plan_interval = p_plan_interval,
    status = p_status,
    anchor_at = p_anchor_at,
    cycle_index = p_cycle_index,
    current_period_start = p_current_period_start,
    current_period_end = p_current_period_end,
    next_charge_at = p_next_charge_at,
    retry_count = p_retry_count,
    card_issuer_code = case when p_mode = 'PAYMENT' then p_card_issuer_code
      else coalesce(p_card_issuer_code, s.card_issuer_code) end,
    card_number_masked = case when p_mode = 'PAYMENT' then p_card_number_masked
      else coalesce(p_card_number_masked, s.card_number_masked) end,
    renewal_lease = case when p_mode = 'REQUEST' then s.renewal_lease else null end,
    renewal_lease_until = case when p_mode = 'REQUEST' then s.renewal_lease_until else null end,
    version = s.version + 1,
    updated_at = pg_catalog.now()
  where s.user_id = p_user_id;

  return 'APPLIED';
end;
$$;

-- 결제 고객 (customer_key, billing_key). 없으면 빈 결과
create or replace function public.ridgeline_billing_find_customer(p_user_id uuid)
returns table (customer_key text, billing_key text)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.customer_key, c.billing_key from private.billing_customers as c where c.user_id = p_user_id;
$$;

-- 계정의 customerKey: 없으면 p_customer_key로 만들고, 있으면 기존 값 (동시 호출에도 계정당 하나)
create or replace function public.ridgeline_billing_ensure_customer(p_user_id uuid, p_customer_key text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  stored_key text;
begin
  insert into private.billing_customers (user_id, customer_key)
  values (p_user_id, p_customer_key)
  on conflict (user_id) do nothing;

  select c.customer_key into stored_key from private.billing_customers as c where c.user_id = p_user_id;

  return stored_key;
end;
$$;

-- 빌링키 바꾸기 (null이면 지움)
create or replace function public.ridgeline_billing_set_billing_key(p_user_id uuid, p_billing_key text)
returns void
language sql
security invoker
set search_path = ''
as $$
  update private.billing_customers as c
  set billing_key = p_billing_key, updated_at = pg_catalog.now()
  where c.user_id = p_user_id;
$$;

-- 저장된 빌링키가 p_expected일 때만 지운다 (그 사이 새로 발급된 키를 지우지 않게)
create or replace function public.ridgeline_billing_clear_billing_key(p_user_id uuid, p_expected text)
returns void
language sql
security invoker
set search_path = ''
as $$
  update private.billing_customers as c
  set billing_key = null, updated_at = pg_catalog.now()
  where c.user_id = p_user_id and c.billing_key = p_expected;
$$;

-- 빌링키로 계정 찾기 (웹훅). 없으면 null
create or replace function public.ridgeline_billing_find_user_by_billing_key(p_billing_key text)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select c.user_id from private.billing_customers as c where c.billing_key = p_billing_key;
$$;

-- 첫 결제 선점 (billing-confirm). 계정 단위 잠금 안에서 한 트랜잭션으로:
-- 1) customerKey가 이 계정 것인지 2) 새 구독 허용 조건(구독 없음·EXPIRED·기간이 끝난 CANCELED)
-- 3) 진행 중(PENDING) 결제 없음 4) 다음 시도 번호(같은 날짜 접두사 주문 수, 0–9)를 확인하고 PENDING 행을 넣는다.
-- 결과 claim_result: 'CLAIMED' | 'CUSTOMER_KEY_MISMATCH' | 'ALREADY_SUBSCRIBED' | 'PAYMENT_IN_PROGRESS' | 'ATTEMPTS_EXHAUSTED'.
-- CLAIMED면 주문번호, 선점 시점의 구독 version(행이 없으면 null), 저장돼 있던 빌링키를 함께 돌려준다.
-- 잠금이 같은 계정의 두 번째 요청을 첫 요청의 선점 커밋 뒤로 미루므로, 두 번째는 PENDING(진행 중) 또는
-- 첫 요청이 쓴 ACTIVE 구독(이미 구독)을 보게 된다 — 첫 요청은 결제를 닫기 전에 구독을 먼저 쓴다.
create or replace function public.ridgeline_billing_claim_first_payment(
  p_user_id uuid,
  p_customer_key text,
  p_order_prefix text,
  p_plan_interval text,
  p_amount integer
)
returns table (
  claim_result text,
  claimed_order_id text,
  subscription_version integer,
  previous_billing_key text
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  stored_customer_key text;
  stored_billing_key text;
  sub_status text;
  sub_period_end timestamptz;
  sub_version integer;
  attempt integer;
  new_order_id text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ridgeline.billing:' || p_user_id::text, 0));

  select c.customer_key, c.billing_key into stored_customer_key, stored_billing_key
  from private.billing_customers as c
  where c.user_id = p_user_id;

  if stored_customer_key is null or stored_customer_key <> p_customer_key then
    return query select 'CUSTOMER_KEY_MISMATCH'::text, null::text, null::integer, null::text;
    return;
  end if;

  select s.status, s.current_period_end, s.version into sub_status, sub_period_end, sub_version
  from public.subscriptions as s
  where s.user_id = p_user_id;

  if sub_status in ('ACTIVE', 'PAST_DUE') or (sub_status = 'CANCELED' and pg_catalog.now() < sub_period_end) then
    return query select 'ALREADY_SUBSCRIBED'::text, null::text, null::integer, null::text;
    return;
  end if;

  if exists (select 1 from public.payments as p where p.user_id = p_user_id and p.status = 'PENDING') then
    return query select 'PAYMENT_IN_PROGRESS'::text, null::text, null::integer, null::text;
    return;
  end if;

  select count(*)::integer into attempt from public.payments as p where pg_catalog.starts_with(p.order_id, p_order_prefix);

  if attempt > 9 then
    return query select 'ATTEMPTS_EXHAUSTED'::text, null::text, null::integer, null::text;
    return;
  end if;

  new_order_id := p_order_prefix || attempt::text;

  insert into public.payments (user_id, order_id, kind, plan_interval, amount, status)
  values (p_user_id, new_order_id, 'FIRST', p_plan_interval, p_amount, 'PENDING');

  return query select 'CLAIMED'::text, new_order_id, sub_version, stored_billing_key;
end;
$$;

-- 갱신 청구 선점 (billing-renew). 첫 결제 선점과 같은 계정 단위 잠금 안에서:
-- 1) 이 실행의 점유 토큰이 그대로인지 2) 진행 중 결제 없음 3) 다음 시도 번호를 확인하고 PENDING 행을 넣는다.
-- 결과 claim_result: 'CLAIMED' | 'LEASE_LOST' | 'PAYMENT_IN_PROGRESS' | 'ATTEMPTS_EXHAUSTED'.
create or replace function public.ridgeline_billing_claim_renewal_payment(
  p_user_id uuid,
  p_lease uuid,
  p_order_prefix text,
  p_plan_interval text,
  p_amount integer
)
returns table (claim_result text, claimed_order_id text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  attempt integer;
  new_order_id text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ridgeline.billing:' || p_user_id::text, 0));

  if not exists (
    select 1 from public.subscriptions as s where s.user_id = p_user_id and s.renewal_lease = p_lease
  ) then
    return query select 'LEASE_LOST'::text, null::text;
    return;
  end if;

  if exists (select 1 from public.payments as p where p.user_id = p_user_id and p.status = 'PENDING') then
    return query select 'PAYMENT_IN_PROGRESS'::text, null::text;
    return;
  end if;

  select count(*)::integer into attempt from public.payments as p where pg_catalog.starts_with(p.order_id, p_order_prefix);

  if attempt > 9 then
    return query select 'ATTEMPTS_EXHAUSTED'::text, null::text;
    return;
  end if;

  new_order_id := p_order_prefix || attempt::text;

  insert into public.payments (user_id, order_id, kind, plan_interval, amount, status)
  values (p_user_id, new_order_id, 'RENEWAL', p_plan_interval, p_amount, 'PENDING');

  return query select 'CLAIMED'::text, new_order_id;
end;
$$;

-- PENDING 결제 닫기 (DONE·FAILED·NEEDS_REVIEW). 닫은 결제의 id, PENDING이 아니면(이미 닫힘) null
create or replace function public.ridgeline_billing_settle_payment(
  p_order_id text,
  p_status text,
  p_payment_key text,
  p_approved_at timestamptz,
  p_receipt_url text,
  p_failure_code text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  settled_id uuid;
begin
  if p_status is null or p_status not in ('DONE', 'FAILED', 'NEEDS_REVIEW') then
    raise exception using errcode = '22023', message = 'INVALID_PAYMENT_STATUS';
  end if;

  update public.payments as p set
    status = p_status,
    payment_key = p_payment_key,
    approved_at = p_approved_at,
    receipt_url = p_receipt_url,
    failure_code = p_failure_code,
    updated_at = pg_catalog.now()
  where p.order_id = p_order_id and p.status = 'PENDING'
  returning p.id into settled_id;

  return settled_id;
end;
$$;

-- 계정의 PENDING 결제 (최대 하나)
create or replace function public.ridgeline_billing_find_pending_payment(p_user_id uuid)
returns setof public.payments
language sql
stable
security invoker
set search_path = ''
as $$
  select * from public.payments as p where p.user_id = p_user_id and p.status = 'PENDING';
$$;

-- p_created_before보다 먼저 만들어진 PENDING 결제 (오래된 순, 최대 50건, 계정이 지워진 행 제외)
create or replace function public.ridgeline_billing_list_stale_pending_payments(
  p_created_before timestamptz,
  p_limit integer
)
returns setof public.payments
language sql
stable
security invoker
set search_path = ''
as $$
  select * from public.payments as p
  where p.status = 'PENDING' and p.created_at < p_created_before and p.user_id is not null
  order by p.created_at
  limit least(greatest(p_limit, 1), 50);
$$;

-- 갱신 대상 점유: 청구 시각이 된 ACTIVE·PAST_DUE, 기간이 끝난 CANCELED 중 점유되지 않은 행을
-- for update skip locked로 최대 50건 골라 이번 호출의 토큰과 만료 시각(now + p_lease_seconds)을 적고 돌려준다.
-- 동시에 돈 다른 실행은 잠긴 행을 건너뛰고, 커밋 뒤에는 점유 표시를 보고 건너뛴다. 점유는 만료되면 다시 잡힌다
-- (함수가 중간에 죽은 경우). 점유는 구독 상태가 아니므로 version을 올리지 않는다.
-- 점유 시점의 version·customer_key·billing_key를 함께 돌려준다.
-- 첫 결제(FIRST) PENDING이 있는 계정은 고르지 않는다: 기간이 끝난 CANCELED를 재구독 확정하는 중이면 저장된 빌링키가
-- 새 구독의 키일 수 있어, 만료 처리가 그 키를 지우지 않게 한다(Edge Function의 expireCandidate도 PENDING을 다시 확인).
-- 갱신(RENEWAL) PENDING이 있는 계정은 고른다 — 그 결제의 결과 반영(settleOwnPending)에 점유 토큰이 필요하다.
create or replace function public.ridgeline_billing_claim_renewals(p_limit integer, p_lease_seconds integer)
returns table (
  user_id uuid,
  plan_interval text,
  status text,
  anchor_at timestamptz,
  cycle_index integer,
  current_period_start timestamptz,
  current_period_end timestamptz,
  next_charge_at timestamptz,
  retry_count integer,
  card_issuer_code text,
  card_number_masked text,
  version integer,
  renewal_lease uuid,
  customer_key text,
  billing_key text
)
language sql
security invoker
set search_path = ''
as $$
  with lease as (
    select pg_catalog.gen_random_uuid() as token
  ),
  due as (
    select s.user_id
    from public.subscriptions as s
    where (
        (s.status in ('ACTIVE', 'PAST_DUE') and s.next_charge_at <= pg_catalog.now())
        or (s.status = 'CANCELED' and s.current_period_end <= pg_catalog.now())
      )
      and (s.renewal_lease_until is null or s.renewal_lease_until <= pg_catalog.now())
      and not exists (
        select 1 from public.payments as p
        where p.user_id = s.user_id and p.status = 'PENDING' and p.kind = 'FIRST'
      )
    order by s.next_charge_at nulls first, s.user_id
    limit least(greatest(p_limit, 1), 50)
    for update of s skip locked
  ),
  claimed as (
    update public.subscriptions as s set
      renewal_lease = (select lease.token from lease),
      renewal_lease_until = pg_catalog.now()
        + pg_catalog.make_interval(secs => greatest(p_lease_seconds, 60)::double precision)
    from due
    where s.user_id = due.user_id
    returning s.*
  )
  select
    c.user_id, c.plan_interval, c.status, c.anchor_at, c.cycle_index, c.current_period_start,
    c.current_period_end, c.next_charge_at, c.retry_count, c.card_issuer_code, c.card_number_masked,
    c.version, c.renewal_lease, bc.customer_key, bc.billing_key
  from claimed as c
  left join private.billing_customers as bc on bc.user_id = c.user_id;
$$;

-- 점유 해제 (토큰이 같을 때만)
create or replace function public.ridgeline_billing_release_renewal(p_user_id uuid, p_lease uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.subscriptions as s
  set renewal_lease = null, renewal_lease_until = null
  where s.user_id = p_user_id and s.renewal_lease = p_lease;
$$;

-- RPC 권한: service_role만
revoke all on function
  public.ridgeline_billing_find_subscription(uuid),
  public.ridgeline_billing_write_subscription(
    uuid, text, text, timestamptz, integer, timestamptz, timestamptz, timestamptz, integer, text, text, integer, text, uuid
  ),
  public.ridgeline_billing_find_customer(uuid),
  public.ridgeline_billing_ensure_customer(uuid, text),
  public.ridgeline_billing_set_billing_key(uuid, text),
  public.ridgeline_billing_clear_billing_key(uuid, text),
  public.ridgeline_billing_find_user_by_billing_key(text),
  public.ridgeline_billing_claim_first_payment(uuid, text, text, text, integer),
  public.ridgeline_billing_claim_renewal_payment(uuid, uuid, text, text, integer),
  public.ridgeline_billing_settle_payment(text, text, text, timestamptz, text, text),
  public.ridgeline_billing_find_pending_payment(uuid),
  public.ridgeline_billing_list_stale_pending_payments(timestamptz, integer),
  public.ridgeline_billing_claim_renewals(integer, integer),
  public.ridgeline_billing_release_renewal(uuid, uuid)
from public, anon, authenticated;

grant execute on function
  public.ridgeline_billing_find_subscription(uuid),
  public.ridgeline_billing_write_subscription(
    uuid, text, text, timestamptz, integer, timestamptz, timestamptz, timestamptz, integer, text, text, integer, text, uuid
  ),
  public.ridgeline_billing_find_customer(uuid),
  public.ridgeline_billing_ensure_customer(uuid, text),
  public.ridgeline_billing_set_billing_key(uuid, text),
  public.ridgeline_billing_clear_billing_key(uuid, text),
  public.ridgeline_billing_find_user_by_billing_key(text),
  public.ridgeline_billing_claim_first_payment(uuid, text, text, text, integer),
  public.ridgeline_billing_claim_renewal_payment(uuid, uuid, text, text, integer),
  public.ridgeline_billing_settle_payment(text, text, text, timestamptz, text, text),
  public.ridgeline_billing_find_pending_payment(uuid),
  public.ridgeline_billing_list_stale_pending_payments(timestamptz, integer),
  public.ridgeline_billing_claim_renewals(integer, integer),
  public.ridgeline_billing_release_renewal(uuid, uuid)
to service_role;
