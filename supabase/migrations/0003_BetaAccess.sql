-- Ridgeline 베타 기간 전체 개방 (F14-B)
--
-- - 베타 동안에는 로그인한 모든 계정에 구독(Plus) 기능을 무료로 연다. 개방 여부는 public.app_settings의 한 행으로 정하고,
--   끄면 원래대로 구독자만 쓸 수 있다(앱 배포 없이 전환 — 클라이언트는 다음 구독 상태 읽기 때 반영한다).
-- - public.app_settings: 앱 전체 설정 한 행(id = true 고정). authenticated는 select만, anon은 읽지 못한다.
--   쓰기 권한은 클라이언트에 주지 않는다 — 운영자가 SQL Editor에서 바꾼다.
-- - public.ridgeline_is_beta_open(): 행이 없거나 값이 null이면 false(닫힘).
-- - 계획(plans) 개수 제한을 "구독자 또는 베타 개방이면 200, 아니면 3"으로 바꾼다(ridgeline_enforce_plan_limit 재정의).
-- - 0002_Subscription.sql 뒤에 적용한다. 여러 번 실행해도 같은 결과가 되도록 멱등하게 작성했다.
--   주의: 0002를 다시 실행하면 ridgeline_enforce_plan_limit가 베타 이전 정의로 돌아가므로 이 파일도 다시 실행한다.
--
-- 베타 끄기 (SQL Editor):
--   update public.app_settings set beta_open = false, updated_at = now();
-- 다시 켜기:
--   update public.app_settings set beta_open = true, updated_at = now();
-- 끄기는 update로만 한다 (행을 지우면 마이그레이션 재실행 때 기본값 true로 다시 열린다).

-- ---------------------------------------------------------------------------
-- 테이블: 앱 전체 설정 (한 행)
-- ---------------------------------------------------------------------------
-- id는 true로만 둘 수 있어(check (id)) 행이 하나뿐이다. beta_open 기본값은 true(이 파일을 적용하면 베타가 열린다).

create table if not exists public.app_settings (
  id boolean primary key default true check (id),
  beta_open boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id)
values (true)
on conflict (id) do nothing;

revoke all on table public.app_settings from public, anon, authenticated;
grant select on table public.app_settings to authenticated;
grant all on table public.app_settings to service_role;

alter table public.app_settings enable row level security;

drop policy if exists app_settings_select_authenticated on public.app_settings;
create policy app_settings_select_authenticated on public.app_settings
  for select
  to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- 베타 개방 판정
-- ---------------------------------------------------------------------------
-- - security invoker: 호출자 권한(RLS 포함)으로 읽는다. authenticated는 정책으로 읽을 수 있고,
--   읽을 수 없는 호출자·행 없음·null은 false(닫힘)다.
-- - search_path는 비우고 이름은 모두 스키마로 한정한다.

create or replace function public.ridgeline_is_beta_open()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select s.beta_open from public.app_settings as s where s.id), false);
$$;

revoke all on function public.ridgeline_is_beta_open() from public, anon;
grant execute on function public.ridgeline_is_beta_open() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 계획 개수 제한: 구독자 또는 베타 개방이면 200, 아니면 3
-- ---------------------------------------------------------------------------
-- 0002의 정의와 한도 식만 다르다(나머지 동작·잠금·오류 형식은 0002 주석 참고).
-- 베타를 끈 뒤 3개를 넘게 가진 무료 계정은 기존 계획을 읽기·수정·삭제할 수 있고 새로 추가만 막힌다(insert 트리거만).
-- 트리거(plans_row_limit)는 0002가 만든 것을 그대로 쓴다 — 함수만 바꾼다.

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

  max_rows := case when public.ridgeline_is_subscriber(new.user_id) or public.ridgeline_is_beta_open() then 200 else 3 end;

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
