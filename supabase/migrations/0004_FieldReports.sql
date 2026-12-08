-- Ridgeline 등산로 현장 제보 (F22)
--
-- 등산로에서 본 상황(통제·위험·길 훼손·시설 고장·야생동물·기타)을 지도 위 위치에 남기고, 다른 사용자도 지도에서 본다.
-- - public.field_reports: 제보 한 건 = 한 행. user_id는 서버 기본값 auth.uid()로 채운다(클라이언트는 보내지 않는다).
--   작성 시각(created_at)·만료 시각(expires_at = 작성 + 30일)은 BEFORE INSERT 트리거가 서버 시각으로 덮어쓴다(클라이언트 값 무시).
-- - 권한: authenticated는 본인 행만 insert·delete·select(RLS). 수정(update)은 없다 — 지우고 다시 쓴다.
--   anon에는 테이블 권한을 주지 않는다. 공개 조회는 security definer 함수 public.ridgeline_list_field_reports로만 한다
--   (작성자 식별 정보 user_id는 돌려주지 않고, 로그인한 경우 내 제보인지 is_mine만 알려 준다).
-- - 남용 방지: 메모 길이(앞뒤 공백 없이 1–300자)·줄바꿈 외 제어문자·좌표·고도 범위는 check 제약(위반 시 SQLSTATE 23514),
--   계정당 최근 24시간 20건 한도는 insert 트리거(SQLSTATE P0001, 메시지 'RIDGELINE_LIMIT_EXCEEDED', detail 'field_reports' —
--   클라이언트 src/shared/cloud/CloudErrorMessage.ts 의 LIMIT_EXCEEDED_MESSAGE 와 같은 값)로 서버에서 지킨다.
-- - 0001_Init.sql 뒤에 적용한다(0002·0003과 순서 무관). 여러 번 실행해도 같은 결과가 되도록 멱등하게 작성했다.
--
-- 운영자가 제보 지우기 (SQL Editor, 검수 UI는 없다):
--   delete from public.field_reports where id = '<제보 id>';
-- 만료된 제보 정리 (조회에서는 이미 빠진다 — 저장 공간을 줄이려면):
--   delete from public.field_reports where expires_at < now();

-- ---------------------------------------------------------------------------
-- 테이블
-- ---------------------------------------------------------------------------
-- 좌표·고도의 범위 check는 NaN·무한대도 거부한다(Postgres에서 NaN은 모든 수보다 크다).
-- 제어문자 check는 줄바꿈(\n)만 허용한다 — 클라이언트 검증(src/shared/report/FieldReportRules.ts)과 같은 범위.
-- 메모 길이 check는 저장된 값 그대로 1–300자이고, 앞뒤에 공백·줄바꿈·탭·CR이 없어야 한다(클라이언트가 trim해서 보낸다).
-- 공백으로 앞뒤를 채운 긴 메모나 공백·줄바꿈만 있는 메모는 거부된다.

create table if not exists public.field_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null,
  lat double precision not null,
  lng double precision not null,
  elevation_m double precision,
  note text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  constraint field_reports_kind check (kind in ('CLOSURE', 'HAZARD', 'TRAIL_DAMAGE', 'FACILITY', 'WILDLIFE', 'OTHER')),
  constraint field_reports_lat_range check (lat between -90 and 90),
  constraint field_reports_lng_range check (lng between -180 and 180),
  constraint field_reports_elevation_range check (elevation_m is null or elevation_m between -500 and 9000),
  constraint field_reports_note_length check (char_length(note) between 1 and 300 and note = btrim(note, E' \n\t\r')),
  constraint field_reports_note_control check (note !~ '[\u0001-\u0009\u000B-\u001F\u007F]')
);

-- ---------------------------------------------------------------------------
-- 인덱스: 경계 상자 조회(위도·경도), 만료 조건, 계정별 최근 24시간 개수
-- ---------------------------------------------------------------------------

create index if not exists field_reports_lat_lng_idx on public.field_reports (lat, lng);
create index if not exists field_reports_expires_at_idx on public.field_reports (expires_at);
create index if not exists field_reports_user_created_at_idx on public.field_reports (user_id, created_at);

-- ---------------------------------------------------------------------------
-- 권한: anon 차단, authenticated는 본인 행만 select·insert·delete (update 없음)
-- ---------------------------------------------------------------------------

revoke all on table public.field_reports from public, anon, authenticated;
grant select, insert, delete on table public.field_reports to authenticated;
grant all on table public.field_reports to service_role;

alter table public.field_reports enable row level security;

-- create policy 에는 if not exists 가 없으므로 지우고 다시 만든다
-- select 정책은 본인 행만 — 직접 조회로 남의 제보(user_id)를 읽지 못하게 한다. 공개 조회는 아래 함수로만.

drop policy if exists field_reports_select_own on public.field_reports;
drop policy if exists field_reports_insert_own on public.field_reports;
drop policy if exists field_reports_delete_own on public.field_reports;
create policy field_reports_select_own on public.field_reports for select to authenticated
  using ((select auth.uid()) = user_id);
create policy field_reports_insert_own on public.field_reports for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy field_reports_delete_own on public.field_reports for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 작성·만료 시각은 서버 기준
-- ---------------------------------------------------------------------------
-- 클라이언트가 created_at·expires_at을 보내도 무시하고 now()·now() + 30일로 덮어쓴다(기기 시계·조작과 무관하게 30일 뒤 만료).
-- security invoker, search_path는 비운다(now()는 pg_catalog라 한정 없이 찾는다).

create or replace function public.ridgeline_set_field_report_times()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.created_at := now();
  new.expires_at := now() + interval '30 days';

  return new;
end;
$$;

revoke all on function public.ridgeline_set_field_report_times() from public, anon, authenticated;

drop trigger if exists field_reports_times on public.field_reports;
create trigger field_reports_times
  before insert on public.field_reports
  for each row execute function public.ridgeline_set_field_report_times();

-- ---------------------------------------------------------------------------
-- 계정당 개수 제한: 최근 24시간 20건
-- ---------------------------------------------------------------------------
-- - 같은 계정의 동시 insert가 한도를 함께 넘지 않도록 계정 단위 advisory 잠금을 건다.
--   이 보장은 READ COMMITTED 격리 수준(Supabase 기본)을 전제로 한다 — 잠금을 얻은 뒤의 count가 앞선 트랜잭션의 커밋된 행을 본다.
--   REPEATABLE READ 이상에서는 스냅샷이 잠금 전에 잡혀 동시 insert가 한도를 넘을 수 있다.
-- - 알려진 한계: 남아 있는 행만 센다. 지우고 다시 올리면 24시간 20건을 넘겨 올릴 수 있다(남은 제보는 언제나 20건 이하).
-- - security invoker: 호출자 권한(RLS 포함)으로 자기 행만 센다. search_path는 비우고 이름은 모두 스키마로 한정한다.
-- - 오류 형식은 0001의 개수 제한과 같다 (클라이언트가 "하루 제보 한도(20건)" 안내로 바꾼다).

create or replace function public.ridgeline_enforce_field_report_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  recent_count bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(tg_table_schema || '.' || tg_table_name || ':' || new.user_id::text, 0)
  );

  select count(*) into recent_count
  from public.field_reports as r
  where r.user_id = new.user_id
    and r.created_at > now() - interval '24 hours';

  if recent_count >= 20 then
    raise exception using
      errcode = 'P0001',
      message = 'RIDGELINE_LIMIT_EXCEEDED',
      detail = tg_table_name;
  end if;

  return new;
end;
$$;

revoke all on function public.ridgeline_enforce_field_report_limit() from public, anon, authenticated;

drop trigger if exists field_reports_row_limit on public.field_reports;
create trigger field_reports_row_limit
  before insert on public.field_reports
  for each row execute function public.ridgeline_enforce_field_report_limit();

-- ---------------------------------------------------------------------------
-- 공개 조회: 경계 상자 안의 만료되지 않은 제보 (최신순 최대 500개)
-- ---------------------------------------------------------------------------
-- - security definer: RLS를 거치지 않고 모든 계정의 제보를 읽되, 열은 고정한다(user_id·이메일·이름은 돌려주지 않는다).
--   is_mine = 호출한 계정의 제보인지 (비로그인이면 auth.uid()가 null이라 false).
-- - 경계 상자가 비정상(최소 > 최대, 위도 ±90°·경도 ±180° 밖, null·NaN, 한 변 5° 초과)이면 빈 결과.
--   한 변 5°는 클라이언트의 0.05° 격자 값 차이에 생기는 부동소수 오차를 허용해 5.000000001까지 받는다.
-- - search_path는 비우고 이름은 모두 스키마로 한정한다. anon·authenticated에 execute.

create or replace function public.ridgeline_list_field_reports(
  min_lat double precision,
  min_lng double precision,
  max_lat double precision,
  max_lng double precision
)
returns table (
  id uuid,
  kind text,
  lat double precision,
  lng double precision,
  elevation_m double precision,
  note text,
  created_at timestamptz,
  expires_at timestamptz,
  is_mine boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.id,
    r.kind,
    r.lat,
    r.lng,
    r.elevation_m,
    r.note,
    r.created_at,
    r.expires_at,
    coalesce(r.user_id = (select auth.uid()), false) as is_mine
  from public.field_reports as r
  where min_lat >= -90 and max_lat <= 90
    and min_lng >= -180 and max_lng <= 180
    and min_lat <= max_lat and min_lng <= max_lng
    and max_lat - min_lat <= 5.000000001
    and max_lng - min_lng <= 5.000000001
    and r.expires_at > now()
    and r.lat between min_lat and max_lat
    and r.lng between min_lng and max_lng
  order by r.created_at desc
  limit 500;
$$;

revoke all on function public.ridgeline_list_field_reports(double precision, double precision, double precision, double precision)
  from public;
grant execute on function public.ridgeline_list_field_reports(double precision, double precision, double precision, double precision)
  to anon, authenticated, service_role;
