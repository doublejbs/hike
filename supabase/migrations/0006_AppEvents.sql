-- Trail Studio 이용 지표 (F34)
--
-- - 외부 분석 도구 없이 방문·기능 사용 이벤트를 public.app_events에 남긴다(웹·모바일 앱·소개 페이지 공용).
-- - 표는 RLS를 켜고 정책을 두지 않는다. anon·authenticated는 표 권한이 없고, 기록은 ridgeline_track_event로만 한다.
--   user_id는 클라이언트가 보내지 않고 함수가 auth.uid()로 채운다(비로그인이면 null).
-- - 읽기는 운영자만(SQL Editor·service_role). 집계 SQL은 docs/ServerSetup.md 14절.
-- - 보관 365일: pg_cron이 있으면 매일 지난 행을 지우는 작업을 등록한다(비밀 값 없음).
-- - 0001~0005 뒤에 적용한다. 여러 번 실행해도 같은 결과가 되도록 멱등하게 작성했다.

create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text not null check (name ~ '^[A-Z][A-Z_]{1,39}$'),
  visitor_id uuid not null,
  session_id uuid not null,
  user_id uuid references auth.users (id) on delete set null,
  platform text not null check (platform in ('WEB', 'APP', 'ABOUT')),
  layout text check (layout is null or layout in ('WIDE', 'COMPACT')),
  props jsonb not null default '{}'::jsonb
    check (jsonb_typeof(props) = 'object' and pg_column_size(props) <= 2048)
);

create index if not exists app_events_created_at_idx on public.app_events (created_at);
create index if not exists app_events_name_created_at_idx on public.app_events (name, created_at);
create index if not exists app_events_visitor_id_idx on public.app_events (visitor_id);

revoke all on table public.app_events from public, anon, authenticated;
grant all on table public.app_events to service_role;

alter table public.app_events enable row level security;

-- ---------------------------------------------------------------------------
-- 기록 함수
-- ---------------------------------------------------------------------------
-- - security definer: 표 권한 없이 한 행만 넣는다. 형식이 틀리면 SQLSTATE 22023.
-- - search_path는 비우고 이름은 모두 스키마로 한정한다.

create or replace function public.ridgeline_track_event(
  p_name text,
  p_visitor_id uuid,
  p_session_id uuid,
  p_platform text,
  p_layout text,
  p_props jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  props jsonb := coalesce(p_props, '{}'::jsonb);
begin
  if p_name is null or p_name !~ '^[A-Z][A-Z_]{1,39}$'
    or p_visitor_id is null or p_session_id is null
    or p_platform is null or p_platform not in ('WEB', 'APP', 'ABOUT')
    or (p_layout is not null and p_layout not in ('WIDE', 'COMPACT'))
    or pg_catalog.jsonb_typeof(props) <> 'object'
    or pg_catalog.pg_column_size(props) > 2048 then
    raise exception using errcode = '22023', message = 'RIDGELINE_INVALID_EVENT';
  end if;

  insert into public.app_events (name, visitor_id, session_id, user_id, platform, layout, props)
  values (p_name, p_visitor_id, p_session_id, auth.uid(), p_platform, p_layout, props);
end;
$$;

revoke all on function public.ridgeline_track_event(text, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.ridgeline_track_event(text, uuid, uuid, text, text, jsonb) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 보관 365일
-- ---------------------------------------------------------------------------
-- cron.schedule은 같은 이름이면 작업을 바꾼다(멱등). pg_cron이 없으면 건너뛴다.

do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'ridgeline-app-events-retention',
      '0 4 * * *',
      $job$delete from public.app_events where created_at < now() - interval '365 days'$job$
    );
  end if;
end;
$$;
