-- Ridgeline 서버 초기 스키마 (F12. 서버 연동·로그인)
--
-- 계정별 계획(plans)·사용자 설정(user_settings)·즐겨찾기(favorite_mountains)·최근 본 산(recent_mountains)을 저장한다.
-- - 모든 테이블은 RLS로 auth.uid() = user_id 인 행만 select/insert/update/delete 할 수 있다.
-- - user_id는 서버 기본값 auth.uid()로 채운다. 클라이언트는 user_id를 보내지 않는다.
-- - 크기 제한은 check 제약(위반 시 SQLSTATE 23514), 계정당 개수 제한은 insert 트리거로 서버에서도 지킨다.
--   - plans·favorite_mountains: 한도를 넘는 insert를 거부한다. SQLSTATE P0001, 메시지 'RIDGELINE_LIMIT_EXCEEDED',
--     detail에 테이블명을 담는다 (클라이언트 src/shared/cloud/CloudErrorMessage.ts 의 LIMIT_EXCEEDED_MESSAGE 와 같은 값).
--   - recent_mountains: 거부하지 않는다. insert 뒤에 그 계정의 viewed_at이 오래된 초과분을 지운다(최근 20개만 남김).
--     viewed_at은 클라이언트 값을 쓰지 않고 insert·update 때 서버 시각(now())으로 정한다(기기 시계가 어긋나도 방금 본 산이 정리되지 않게).
-- - anon 역할에는 아무 권한도 주지 않는다. 로그인한 사용자(authenticated)만 접근한다.
-- - 여러 번 실행해도 같은 결과가 되도록 멱등하게 작성했다.

-- ---------------------------------------------------------------------------
-- 테이블
-- ---------------------------------------------------------------------------

create table if not exists public.plans (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  constraint plans_id_length check (char_length(id) between 1 and 200),
  constraint plans_data_size check (pg_column_size(data) <= 4194304) -- 4 MB
);

create table if not exists public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  constraint user_settings_data_size check (pg_column_size(data) <= 16384) -- 16 KB
);

create table if not exists public.favorite_mountains (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mountain_id text not null,
  mountain jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, mountain_id),
  constraint favorite_mountains_id_length check (char_length(mountain_id) between 1 and 200),
  constraint favorite_mountains_mountain_size check (pg_column_size(mountain) <= 4096) -- 4 KB
);

create table if not exists public.recent_mountains (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mountain_id text not null,
  mountain jsonb not null,
  viewed_at timestamptz not null default now(),
  primary key (user_id, mountain_id),
  constraint recent_mountains_id_length check (char_length(mountain_id) between 1 and 200),
  constraint recent_mountains_mountain_size check (pg_column_size(mountain) <= 4096) -- 4 KB
);

-- ---------------------------------------------------------------------------
-- 인덱스 (목록은 계정별 시각 내림차순으로 읽는다)
-- ---------------------------------------------------------------------------

create index if not exists plans_user_updated_at_idx on public.plans (user_id, updated_at desc);
create index if not exists favorite_mountains_user_created_at_idx on public.favorite_mountains (user_id, created_at desc);
create index if not exists recent_mountains_user_viewed_at_idx on public.recent_mountains (user_id, viewed_at desc);

-- ---------------------------------------------------------------------------
-- 권한: anon 차단, authenticated는 행 단위 RLS 아래에서만 CRUD
-- ---------------------------------------------------------------------------

revoke all on table public.plans, public.user_settings, public.favorite_mountains, public.recent_mountains from anon;
revoke all on table public.plans, public.user_settings, public.favorite_mountains, public.recent_mountains from public;
grant select, insert, update, delete
  on table public.plans, public.user_settings, public.favorite_mountains, public.recent_mountains
  to authenticated;

alter table public.plans enable row level security;
alter table public.user_settings enable row level security;
alter table public.favorite_mountains enable row level security;
alter table public.recent_mountains enable row level security;

-- create policy 에는 if not exists 가 없으므로 지우고 다시 만든다
-- (select auth.uid()) 형태는 행마다 함수를 다시 부르지 않도록 하는 Supabase 권장 방식이다

drop policy if exists plans_select_own on public.plans;
drop policy if exists plans_insert_own on public.plans;
drop policy if exists plans_update_own on public.plans;
drop policy if exists plans_delete_own on public.plans;
create policy plans_select_own on public.plans for select to authenticated
  using ((select auth.uid()) = user_id);
create policy plans_insert_own on public.plans for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy plans_update_own on public.plans for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy plans_delete_own on public.plans for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists user_settings_select_own on public.user_settings;
drop policy if exists user_settings_insert_own on public.user_settings;
drop policy if exists user_settings_update_own on public.user_settings;
drop policy if exists user_settings_delete_own on public.user_settings;
create policy user_settings_select_own on public.user_settings for select to authenticated
  using ((select auth.uid()) = user_id);
create policy user_settings_insert_own on public.user_settings for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy user_settings_update_own on public.user_settings for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy user_settings_delete_own on public.user_settings for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists favorite_mountains_select_own on public.favorite_mountains;
drop policy if exists favorite_mountains_insert_own on public.favorite_mountains;
drop policy if exists favorite_mountains_update_own on public.favorite_mountains;
drop policy if exists favorite_mountains_delete_own on public.favorite_mountains;
create policy favorite_mountains_select_own on public.favorite_mountains for select to authenticated
  using ((select auth.uid()) = user_id);
create policy favorite_mountains_insert_own on public.favorite_mountains for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy favorite_mountains_update_own on public.favorite_mountains for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy favorite_mountains_delete_own on public.favorite_mountains for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists recent_mountains_select_own on public.recent_mountains;
drop policy if exists recent_mountains_insert_own on public.recent_mountains;
drop policy if exists recent_mountains_update_own on public.recent_mountains;
drop policy if exists recent_mountains_delete_own on public.recent_mountains;
create policy recent_mountains_select_own on public.recent_mountains for select to authenticated
  using ((select auth.uid()) = user_id);
create policy recent_mountains_insert_own on public.recent_mountains for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy recent_mountains_update_own on public.recent_mountains for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy recent_mountains_delete_own on public.recent_mountains for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 계정당 개수 제한 트리거 (거부: plans·favorite_mountains)
-- ---------------------------------------------------------------------------
-- 인자: tg_argv[0] = 최대 행 수, tg_argv[1] = user_id와 함께 기본 키를 이루는 열 이름
-- - BEFORE INSERT 트리거는 upsert(insert ... on conflict do update)에서도 실행된다.
--   같은 키의 행이 이미 있으면 결과가 update이므로 개수가 늘지 않아 통과시킨다.
-- - 같은 계정의 동시 insert가 한도를 함께 넘지 않도록 계정·테이블 단위 advisory 잠금을 건다.
-- - security invoker: 호출자 권한(RLS 포함)으로 자기 행만 센다. search_path는 비우고 이름은 모두 스키마로 한정한다.
-- - 키 값은 행 전체를 jsonb로 바꾸지 않고(plans.data는 최대 4 MB) 키 열만 읽는다: ($1).<열> 에 new를 넘긴다.

create or replace function public.ridgeline_enforce_row_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  max_rows integer := tg_argv[0]::integer;
  key_column text := tg_argv[1];
  key_value text;
  key_exists boolean;
  row_count bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(tg_table_schema || '.' || tg_table_name || ':' || new.user_id::text, 0)
  );

  execute pg_catalog.format('select ($1).%I::text', key_column) into key_value using new;

  execute pg_catalog.format(
    'select exists (select 1 from %I.%I where user_id = $1 and %I = $2)',
    tg_table_schema, tg_table_name, key_column
  ) into key_exists using new.user_id, key_value;

  if key_exists then
    return new;
  end if;

  execute pg_catalog.format('select count(*) from %I.%I where user_id = $1', tg_table_schema, tg_table_name)
    into row_count using new.user_id;

  if row_count >= max_rows then
    raise exception using
      errcode = 'P0001',
      message = 'RIDGELINE_LIMIT_EXCEEDED',
      detail = tg_table_name;
  end if;

  return new;
end;
$$;

drop trigger if exists plans_row_limit on public.plans;
create trigger plans_row_limit
  before insert on public.plans
  for each row execute function public.ridgeline_enforce_row_limit('200', 'id');

drop trigger if exists favorite_mountains_row_limit on public.favorite_mountains;
create trigger favorite_mountains_row_limit
  before insert on public.favorite_mountains
  for each row execute function public.ridgeline_enforce_row_limit('100', 'mountain_id');

-- ---------------------------------------------------------------------------
-- 최근 본 산: 본 시각은 서버 기준
-- ---------------------------------------------------------------------------
-- - 기기 시계가 어긋나면(과거로 늦음) 방금 본 산이 아래 정리 트리거에서 오래된 것으로 지워질 수 있으므로,
--   insert와 update(같은 산을 다시 봐서 upsert가 update로 끝남) 모두 viewed_at을 now()로 덮어쓴다.
--   클라이언트는 viewed_at을 보내지 않는다(보내도 무시된다).
-- - BEFORE 트리거이므로 AFTER INSERT 정리 트리거는 서버 시각으로 정렬한다.
-- - security invoker, search_path는 비운다(now()는 pg_catalog라 한정 없이 찾는다).

create or replace function public.ridgeline_set_recent_viewed_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.viewed_at := now();

  return new;
end;
$$;

drop trigger if exists recent_mountains_viewed_at on public.recent_mountains;
create trigger recent_mountains_viewed_at
  before insert or update on public.recent_mountains
  for each row execute function public.ridgeline_set_recent_viewed_at();

-- ---------------------------------------------------------------------------
-- 최근 본 산: 한도 초과분 정리 (거부하지 않음)
-- ---------------------------------------------------------------------------
-- 인자: tg_argv[0] = 남길 최대 행 수
-- - 클라이언트의 로컬 목록이 서버와 달라도(다른 기기에서 바뀜·첫 불러오기 전) 기록이 거부되지 않도록,
--   insert 뒤에 그 계정의 행을 viewed_at 최신순으로 세어 초과분(오래된 것)을 지운다.
-- - AFTER INSERT 트리거는 upsert가 update로 끝나면(같은 산을 다시 봄) 실행되지 않는다 — 개수가 늘지 않으므로 충분하다.
-- - 같은 계정의 동시 insert가 서로의 행을 못 본 채 정리하지 않도록 계정 단위 advisory 잠금을 건다.
-- - security invoker: 호출자 권한(RLS 포함)으로 실행되어 본인 행만 지운다. search_path는 비우고 이름은 스키마로 한정한다.

create or replace function public.ridgeline_trim_recent_mountains()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  max_rows integer := tg_argv[0]::integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(tg_table_schema || '.' || tg_table_name || ':' || new.user_id::text, 0)
  );

  delete from public.recent_mountains as recent
  where recent.user_id = new.user_id
    and recent.mountain_id in (
      select kept.mountain_id
      from public.recent_mountains as kept
      where kept.user_id = new.user_id
      order by kept.viewed_at desc, kept.mountain_id desc
      offset max_rows
    );

  return null;
end;
$$;

-- 예전의 거부 트리거는 떼어 낸다 (최근 본 산은 거부하지 않는다)
drop trigger if exists recent_mountains_row_limit on public.recent_mountains;
drop trigger if exists recent_mountains_trim on public.recent_mountains;
create trigger recent_mountains_trim
  after insert on public.recent_mountains
  for each row execute function public.ridgeline_trim_recent_mountains('20');
