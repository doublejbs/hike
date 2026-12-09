-- Ridgeline 계획 공유(링크)·수정 권한 (F31)
--
-- 저장한 계획(public.plans)을 링크로 공유한다. 실시간 공동 편집은 아니다 — 나중 저장이 덮어쓴다.
-- - public.plan_shares: 계획 하나당 공유 한 행 (owner_id, plan_id)는 plans (user_id, id)를 가리키고, 계획을 지우면 공유도 지워진다(cascade).
--   view_token(보기 링크)·edit_token(수정 링크)은 서로 다른 64자 hex 토큰이고, null이면 그 링크는 꺼져 있다.
-- - public.plan_share_editors: 수정 링크로 들어와 로그인한 편집자 (공유당 최대 20명). 편집자 신원은 어떤 함수도 돌려주지 않는다
--   (주인에게도 인원 수만).
-- - 두 테이블 모두 RLS를 켜고 정책을 두지 않으며 anon·authenticated에 테이블 권한을 주지 않는다.
--   접근은 아래 security definer 함수로만 한다 (모두 search_path = '', 스키마로 한정한 이름, revoke 후 필요한 역할에만 execute):
--   1. ridgeline_get_plan_share(p_plan_id)                      authenticated — 내 계획의 공유 상태(토큰 둘·편집자 수)
--   2. ridgeline_set_plan_share(p_plan_id, p_view, p_edit, p_rotate_edit)  authenticated — 주인만 켜기·끄기·수정 링크 새로 만들기
--   3. ridgeline_open_shared_plan(p_token, p_join)              anon·authenticated — 링크로 열기(수정 링크 + 로그인 + p_join이면 편집자 등록)
--   4. ridgeline_save_shared_plan(p_token, p_data)              authenticated — 편집자(또는 주인)가 계획을 덮어쓴다
--   5. ridgeline_list_shared_plans()                            authenticated — 내가 편집자인 공유 요약 (최근 수정순 50개)
--   6. ridgeline_leave_shared_plan(p_token)                     authenticated — 내 편집자 등록 지우기
-- - 링크 켜기(2번에서 꺼져 있던 링크를 새로 켬·수정 링크 새로 만들기)는 Plus 전용: 구독자 또는 베타 개방 중이 아니면 SQLSTATE P0001,
--   메시지 'RIDGELINE_SUBSCRIPTION_REQUIRED'. 끄기(하나만 끄기 포함)·켜져 있는 링크 유지는 구독이 끝나도 할 수 있다.
--   이미 켠 링크는 구독·베타가 끝나도 계속 열린다(의도). 링크로 보기·수정은 무료.
-- - 권한 없음(내 계획이 아님·로그인 안 함·편집자가 아님·없는 토큰으로 저장)은 SQLSTATE P0001, 메시지 'RIDGELINE_SHARE_FORBIDDEN'.
--   저장할 data가 계획 모양(객체, name 문자열·mountain 객체·path/waypoints 배열)이 아니면 SQLSTATE 22023, 메시지 'RIDGELINE_INVALID_PLAN'.
--   (클라이언트 src/shared/cloud/CloudErrorMessage.ts 의 SUBSCRIPTION_REQUIRED_MESSAGE·SHARE_FORBIDDEN_MESSAGE 와 같은 값)
-- - 없는 토큰·꺼진 링크·형식이 틀린 토큰은 열기에서 모두 같은 빈 결과다 (존재 여부 외 정보 없음). 토큰은 오류 메시지·detail에 넣지 않는다.
-- - plans의 기존 RLS·트리거는 바꾸지 않는다. 편집자 저장은 update만 하므로 주인의 계획 수 한도와 관계없다.
--   크기 제한(plans_data_size, 4 MB)은 그대로 적용된다(위반 시 SQLSTATE 23514).
-- - 0001_Init.sql·0002_Subscription.sql·0003_BetaAccess.sql 뒤에 적용한다(0004와 순서 무관).
--   여러 번 실행해도 같은 결과가 되도록 멱등하게 작성했다.
--
-- 운영자가 특정 계획의 공유 끄기 (SQL Editor — 편집자 등록도 cascade로 지워진다):
--   delete from public.plan_shares where owner_id = '<사용자 id>' and plan_id = '<계획 id>';
-- 수정 링크만 끄기 (보기 링크는 유지):
--   delete from public.plan_share_editors where share_id = '<공유 id>';
--   update public.plan_shares set edit_token = null, updated_at = now() where id = '<공유 id>';

-- ---------------------------------------------------------------------------
-- 테이블
-- ---------------------------------------------------------------------------
-- 토큰 형식 check는 함수가 만드는 값(64자 소문자 hex)만 받는다. unique 제약이 토큰 조회 인덱스를 겸한다.

create table if not exists public.plan_shares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  plan_id text not null,
  view_token text unique,
  edit_token text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plan_shares_plan_fkey foreign key (owner_id, plan_id)
    references public.plans (user_id, id) on delete cascade,
  constraint plan_shares_owner_plan_key unique (owner_id, plan_id),
  constraint plan_shares_view_token_format check (view_token is null or view_token ~ '^[0-9a-f]{64}$'),
  constraint plan_shares_edit_token_format check (edit_token is null or edit_token ~ '^[0-9a-f]{64}$')
);

create table if not exists public.plan_share_editors (
  share_id uuid not null references public.plan_shares (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (share_id, user_id)
);

-- 내가 편집자인 공유 목록(5번)·나가기(6번)는 user_id로 찾는다
create index if not exists plan_share_editors_user_idx on public.plan_share_editors (user_id);

-- ---------------------------------------------------------------------------
-- 권한: anon·authenticated 테이블 권한 없음, RLS 켜고 정책 없음 (함수로만 접근)
-- ---------------------------------------------------------------------------

revoke all on table public.plan_shares, public.plan_share_editors from public, anon, authenticated;
grant all on table public.plan_shares, public.plan_share_editors to service_role;

alter table public.plan_shares enable row level security;
alter table public.plan_share_editors enable row level security;

-- ---------------------------------------------------------------------------
-- 토큰 만들기 (내부용 — 다른 함수만 부른다)
-- ---------------------------------------------------------------------------
-- 추측할 수 없는 값: gen_random_uuid() 두 개를 이어 붙이고 '-'를 지운 64자 hex (확장 불필요, PG13+ 내장).

create or replace function public.ridgeline_new_share_token()
returns text
language sql
volatile
security invoker
set search_path = ''
as $$
  select pg_catalog.replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '');
$$;

revoke all on function public.ridgeline_new_share_token() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. 내 계획의 공유 상태
-- ---------------------------------------------------------------------------
-- 비로그인(auth.uid() null)·내 계획이 아님·공유 없음은 모두 빈 결과. 편집자는 인원 수만 돌려준다.

create or replace function public.ridgeline_get_plan_share(p_plan_id text)
returns table (
  view_token text,
  edit_token text,
  editor_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.view_token,
    s.edit_token,
    (select count(*)::integer from public.plan_share_editors as e where e.share_id = s.id) as editor_count
  from public.plan_shares as s
  where s.owner_id = (select auth.uid())
    and s.plan_id = p_plan_id;
$$;

revoke all on function public.ridgeline_get_plan_share(text) from public, anon, authenticated;
grant execute on function public.ridgeline_get_plan_share(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. 공유 켜기·끄기·수정 링크 새로 만들기 (주인만)
-- ---------------------------------------------------------------------------
-- - 내 계획이 아니면(비로그인 포함) RIDGELINE_SHARE_FORBIDDEN.
-- - 지금 행을 잠그고(for update) 읽은 뒤, 새로 켜는 것이 있을 때만 구독자 또는 베타 개방이어야 한다
--   (아니면 RIDGELINE_SUBSCRIPTION_REQUIRED). 새로 켜기 = 보기를 원하는데 지금 보기 토큰이 없음, 수정을 원하는데 지금 수정 토큰이 없음,
--   또는 p_rotate_edit. 공유 행이 없으면 원하는 링크는 모두 새로 켜기다. 끄기·켜져 있는 링크 유지는 검사하지 않는다
--   (구독이 끝난 주인도 링크를 하나씩 끌 수 있다).
-- - 켜면 토큰이 없을 때만 새로 만든다(이미 있으면 유지 — 보낸 링크가 계속 열린다). 끄면 null.
-- - 수정을 끄거나 p_rotate_edit이면 편집자를 모두 지운다. p_rotate_edit이고 수정이 켜져 있으면 수정 토큰도 새로 만든다.
-- - 둘 다 끄면 공유 행을 지우고 빈 결과(1번에서 "공유 없음"과 같다). 결과 형식은 1번과 같다.
-- - 같은 공유를 동시에 바꾸는 호출은 공유 행 잠금(for update)으로 차례로 처리한다.

create or replace function public.ridgeline_set_plan_share(
  p_plan_id text,
  p_view boolean,
  p_edit boolean,
  p_rotate_edit boolean default false
)
returns table (
  view_token text,
  edit_token text,
  editor_count integer
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_wants_view boolean := coalesce(p_view, false);
  v_wants_edit boolean := coalesce(p_edit, false);
  v_rotate boolean := coalesce(p_rotate_edit, false);
  v_share public.plan_shares%rowtype;
  v_has_share boolean;
  v_is_enabling boolean;
  v_share_id uuid;
begin
  if v_uid is null
    or not exists (select 1 from public.plans as p where p.user_id = v_uid and p.id = p_plan_id) then
    raise exception using errcode = 'P0001', message = 'RIDGELINE_SHARE_FORBIDDEN';
  end if;

  select s.* into v_share
  from public.plan_shares as s
  where s.owner_id = v_uid and s.plan_id = p_plan_id
  for update;

  v_has_share := found;

  if not v_wants_view and not v_wants_edit then
    delete from public.plan_shares as s where s.owner_id = v_uid and s.plan_id = p_plan_id;

    return;
  end if;

  v_is_enabling := not v_has_share
    or v_rotate
    or (v_wants_view and v_share.view_token is null)
    or (v_wants_edit and v_share.edit_token is null);

  if v_is_enabling and not (public.ridgeline_is_subscriber(v_uid) or public.ridgeline_is_beta_open()) then
    raise exception using errcode = 'P0001', message = 'RIDGELINE_SUBSCRIPTION_REQUIRED';
  end if;

  if v_has_share then
    v_share_id := v_share.id;
  else
    insert into public.plan_shares as s (owner_id, plan_id)
    values (v_uid, p_plan_id)
    on conflict (owner_id, plan_id) do nothing;

    select s.id into v_share_id
    from public.plan_shares as s
    where s.owner_id = v_uid and s.plan_id = p_plan_id
    for update;
  end if;

  if not v_wants_edit or v_rotate then
    delete from public.plan_share_editors as e where e.share_id = v_share_id;
  end if;

  update public.plan_shares as s
  set
    view_token = case
      when not v_wants_view then null
      else coalesce(s.view_token, public.ridgeline_new_share_token())
    end,
    edit_token = case
      when not v_wants_edit then null
      when v_rotate or s.edit_token is null then public.ridgeline_new_share_token()
      else s.edit_token
    end,
    updated_at = now()
  where s.id = v_share_id;

  return query
    select
      s.view_token,
      s.edit_token,
      (select count(*)::integer from public.plan_share_editors as e where e.share_id = s.id)
    from public.plan_shares as s
    where s.id = v_share_id;
end;
$$;

revoke all on function public.ridgeline_set_plan_share(text, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.ridgeline_set_plan_share(text, boolean, boolean, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. 링크로 열기 (anon·authenticated)
-- ---------------------------------------------------------------------------
-- - 형식이 틀린 토큰(64자 소문자 hex가 아님)·없는 토큰·꺼진 링크는 모두 빈 결과.
-- - 보기 토큰: role 'view'. 주인 본인이면 토큰과 관계없이 role 'edit', is_owner true(편집자로 등록하지 않는다).
-- - 수정 토큰: 비로그인이면 role 'view' + needs_login. 로그인했고 이미 편집자면 p_join과 관계없이 role 'edit'.
--   편집자가 아니면 링크를 연 것만으로는 등록하지 않는다(옵트인): p_join이 false면 role 'view' + can_join,
--   p_join이 true일 때만 편집자로 등록하고 role 'edit'. 편집자가 20명이면 등록하지 않고 role 'view' + is_editor_full.
--   공유 행을 잠그고 토큰을 다시 확인한다(동시 등록이 20명을 넘지 않게, 그 사이 수정 링크를 새로 만들었으면 빈 결과).
-- - 돌려주는 것: 계획 data·updated_at·role·needs_login·is_editor_full·is_owner·can_join.
--   owner_id·다른 토큰·편집자 정보는 돌려주지 않는다.
-- - 옛 시그니처(p_token만 받던 것)는 지운다.

drop function if exists public.ridgeline_open_shared_plan(text);

create or replace function public.ridgeline_open_shared_plan(p_token text, p_join boolean default false)
returns table (
  data jsonb,
  updated_at timestamptz,
  role text,
  needs_login boolean,
  is_editor_full boolean,
  is_owner boolean,
  can_join boolean
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_share public.plan_shares%rowtype;
  v_role text := 'view';
  v_needs_login boolean := false;
  v_is_full boolean := false;
  v_is_owner boolean := false;
  v_can_join boolean := false;
  v_editor_count integer;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  select s.* into v_share
  from public.plan_shares as s
  where s.view_token = p_token or s.edit_token = p_token
  limit 1;

  if not found then
    return;
  end if;

  v_is_owner := v_uid is not null and v_share.owner_id = v_uid;

  if v_is_owner then
    v_role := 'edit';
  elsif v_share.edit_token is not distinct from p_token then
    if v_uid is null then
      v_needs_login := true;
    else
      select s.* into v_share
      from public.plan_shares as s
      where s.id = v_share.id and s.edit_token = p_token
      for update;

      if not found then
        return;
      end if;

      if exists (
        select 1 from public.plan_share_editors as e where e.share_id = v_share.id and e.user_id = v_uid
      ) then
        v_role := 'edit';
      else
        select count(*)::integer into v_editor_count
        from public.plan_share_editors as e
        where e.share_id = v_share.id;

        if v_editor_count >= 20 then
          v_is_full := true;
        elsif not coalesce(p_join, false) then
          v_can_join := true;
        else
          insert into public.plan_share_editors (share_id, user_id)
          values (v_share.id, v_uid)
          on conflict (share_id, user_id) do nothing;

          v_role := 'edit';
        end if;
      end if;
    end if;
  end if;

  return query
    select p.data, p.updated_at, v_role, v_needs_login, v_is_full, v_is_owner, v_can_join
    from public.plans as p
    where p.user_id = v_share.owner_id and p.id = v_share.plan_id;
end;
$$;

revoke all on function public.ridgeline_open_shared_plan(text, boolean) from public, anon, authenticated;
grant execute on function public.ridgeline_open_shared_plan(text, boolean) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. 공유 계획 저장 (편집자 또는 주인)
-- ---------------------------------------------------------------------------
-- - 수정 토큰이고 호출자가 그 공유의 편집자(또는 주인)일 때만 plans.data를 바꾼다. 아니면 RIDGELINE_SHARE_FORBIDDEN
--   (비로그인·형식이 틀린 토큰·꺼진 링크·편집자 해제 모두 같은 오류).
-- - 공유 행을 for share로 잠근다: 그 사이 주인이 링크를 끄거나 새로 만들면(for update) 이 저장이 끝난 뒤에 처리되고,
--   먼저 끄거나 새로 만들었으면 토큰이 맞지 않아 RIDGELINE_SHARE_FORBIDDEN이다.
-- - data는 계획 모양이어야 한다(아니면 RIDGELINE_INVALID_PLAN): 객체, name 문자열, mountain 객체, path·waypoints 배열.
--   세부 검증은 클라이언트가 읽을 때(validateRoutePlan) 한다 — 통과하지 못한 계획은 주인 목록에 "손상된 계획"으로 보인다.
-- - id는 원래 계획 id로, updatedAt은 서버 시각(ISO 8601 UTC)으로 덮어쓰고, createdAt은 저장돼 있던 값을 지킨다.
-- - updated_at = now(). 새 updated_at을 돌려준다. 크기 제한(4 MB)은 plans의 check 제약이 지킨다.

create or replace function public.ridgeline_save_shared_plan(p_token text, p_data jsonb)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_share public.plan_shares%rowtype;
  v_now timestamptz := now();
  v_updated_at timestamptz;
begin
  if v_uid is null or p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'P0001', message = 'RIDGELINE_SHARE_FORBIDDEN';
  end if;

  select s.* into v_share
  from public.plan_shares as s
  where s.edit_token = p_token
  for share;

  if not found
    or (
      v_share.owner_id <> v_uid
      and not exists (
        select 1 from public.plan_share_editors as e where e.share_id = v_share.id and e.user_id = v_uid
      )
    ) then
    raise exception using errcode = 'P0001', message = 'RIDGELINE_SHARE_FORBIDDEN';
  end if;

  if p_data is null
    or pg_catalog.jsonb_typeof(p_data) is distinct from 'object'
    or pg_catalog.jsonb_typeof(p_data -> 'name') is distinct from 'string'
    or pg_catalog.jsonb_typeof(p_data -> 'mountain') is distinct from 'object'
    or pg_catalog.jsonb_typeof(p_data -> 'path') is distinct from 'array'
    or pg_catalog.jsonb_typeof(p_data -> 'waypoints') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'RIDGELINE_INVALID_PLAN';
  end if;

  update public.plans as p
  set
    data = p_data
      || pg_catalog.jsonb_build_object(
        'id', v_share.plan_id,
        'updatedAt', pg_catalog.to_char(v_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      )
      || case
        when p.data ? 'createdAt' then pg_catalog.jsonb_build_object('createdAt', p.data -> 'createdAt')
        else '{}'::jsonb
      end,
    updated_at = v_now
  where p.user_id = v_share.owner_id and p.id = v_share.plan_id
  returning p.updated_at into v_updated_at;

  if v_updated_at is null then
    raise exception using errcode = 'P0001', message = 'RIDGELINE_SHARE_FORBIDDEN';
  end if;

  return v_updated_at;
end;
$$;

revoke all on function public.ridgeline_save_shared_plan(text, jsonb) from public, anon, authenticated;
grant execute on function public.ridgeline_save_shared_plan(text, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. 내가 편집자인 공유 목록 (최근 수정순 50개)
-- ---------------------------------------------------------------------------
-- 요약만 돌려준다: 수정 토큰(그 링크로 다시 열기·나가기)·계획 이름·산 이름(각 200자까지, 문자열이 아니면 null)·updated_at.
-- 계획 전체(data)는 열 때(3번) 받는다. 비로그인이면 빈 결과. 결과 열이 바뀌었으므로 옛 함수를 지우고 만든다.

drop function if exists public.ridgeline_list_shared_plans();

create or replace function public.ridgeline_list_shared_plans()
returns table (
  edit_token text,
  plan_name text,
  mountain_name text,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.edit_token,
    case
      when pg_catalog.jsonb_typeof(p.data -> 'name') = 'string' then pg_catalog.left(p.data ->> 'name', 200)
    end as plan_name,
    case
      when pg_catalog.jsonb_typeof(p.data -> 'mountain' -> 'name') = 'string'
        then pg_catalog.left(p.data -> 'mountain' ->> 'name', 200)
    end as mountain_name,
    p.updated_at
  from public.plan_share_editors as e
  join public.plan_shares as s on s.id = e.share_id
  join public.plans as p on p.user_id = s.owner_id and p.id = s.plan_id
  where e.user_id = (select auth.uid())
    and s.edit_token is not null
    and s.owner_id <> e.user_id
  order by p.updated_at desc
  limit 50;
$$;

revoke all on function public.ridgeline_list_shared_plans() from public, anon, authenticated;
grant execute on function public.ridgeline_list_shared_plans() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. 편집자에서 나가기
-- ---------------------------------------------------------------------------
-- 내 등록만 지운다. 비로그인·형식이 틀린 토큰·없는 토큰이면 아무 일도 없다(오류 없음).

create or replace function public.ridgeline_leave_shared_plan(p_token text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.plan_share_editors as e
  using public.plan_shares as s
  where e.share_id = s.id
    and e.user_id = (select auth.uid())
    and p_token ~ '^[0-9a-f]{64}$'
    and s.edit_token = p_token;
$$;

revoke all on function public.ridgeline_leave_shared_plan(text) from public, anon, authenticated;
grant execute on function public.ridgeline_leave_shared_plan(text) to authenticated, service_role;
