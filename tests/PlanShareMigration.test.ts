import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SHARE_FORBIDDEN_MESSAGE, SUBSCRIPTION_REQUIRED_MESSAGE } from '@shared/cloud/CloudErrorMessage';
import { PLAN_SHARE_EDITOR_LIMIT } from '@shared/share/PlanShareCodec';
import { PLAN_SHARE_TOKEN_PATTERN } from '@shared/share/PlanShareLink';
import { PlanShareRole } from '@shared/share/PlanShareRole';
import { CloudRpc } from '@renderer/cloud/CloudRpc';

/** 함수 정의 전체 (create … as $$ … $$;) */
const readFunctionBlock = (sql: string, name: string): string => {
  const start = sql.indexOf(`create or replace function ${name}(`);

  if (start < 0) {
    return '';
  }

  const bodyStart = sql.indexOf('as $$', start);
  const bodyEnd = sql.indexOf('$$;', bodyStart + 'as $$'.length);

  return sql.slice(start, bodyEnd + '$$;'.length);
};

/** 함수 선언부(본문 앞) */
const readFunctionHeader = (block: string): string => block.slice(0, block.indexOf('as $$'));

/** 주석 줄을 뺀 SQL (권한 검사가 주석의 예시 문장에 속지 않게) */
const stripComments = (sql: string): string =>
  sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');

const SHARE_FUNCTIONS: Array<{ rpc: CloudRpc; signature: string; isPublic: boolean }> = [
  { rpc: CloudRpc.GET_PLAN_SHARE, signature: '(text)', isPublic: false },
  { rpc: CloudRpc.SET_PLAN_SHARE, signature: '(text, boolean, boolean, boolean)', isPublic: false },
  { rpc: CloudRpc.OPEN_SHARED_PLAN, signature: '(text, boolean)', isPublic: true },
  { rpc: CloudRpc.SAVE_SHARED_PLAN, signature: '(text, jsonb)', isPublic: false },
  { rpc: CloudRpc.LIST_SHARED_PLANS, signature: '()', isPublic: false },
  { rpc: CloudRpc.LEAVE_SHARED_PLAN, signature: '(text)', isPublic: false },
];

describe('0005_PlanShares.sql (정적 검사 — 로컬 Postgres 없이 지킬 규칙)', () => {
  const raw = readFileSync(resolve('supabase/migrations/0005_PlanShares.sql'), 'utf8');
  const sql = stripComments(raw);

  it('테이블은 멱등하게 만들고, 계획을 지우면 공유·편집자도 지워진다', () => {
    expect(sql).toContain('create table if not exists public.plan_shares (');
    expect(sql).toContain('create table if not exists public.plan_share_editors (');
    expect(sql).not.toMatch(/create table public\./);
    expect(sql).not.toMatch(/create index (?!if not exists)/);
    expect(sql).toMatch(
      /foreign key \(owner_id, plan_id\)\s+references public\.plans \(user_id, id\) on delete cascade/,
    );
    expect(sql).toContain('constraint plan_shares_owner_plan_key unique (owner_id, plan_id)');
    expect(sql).toContain('view_token text unique,');
    expect(sql).toContain('edit_token text unique,');
    expect(sql).toContain('share_id uuid not null references public.plan_shares (id) on delete cascade,');
    expect(sql).toContain('user_id uuid not null references auth.users (id) on delete cascade,');
    expect(sql).toContain('primary key (share_id, user_id)');
  });

  it('토큰 형식은 클라이언트와 같고, 토큰은 gen_random_uuid 두 개로 만든다', () => {
    expect(PLAN_SHARE_TOKEN_PATTERN.source).toBe('^[0-9a-f]{64}$');
    expect(sql).toContain("view_token is null or view_token ~ '^[0-9a-f]{64}$'");
    expect(sql).toContain("edit_token is null or edit_token ~ '^[0-9a-f]{64}$'");
    expect(sql).toContain(
      "pg_catalog.replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '')",
    );
  });

  it('두 테이블은 RLS를 켜고 정책을 두지 않으며 anon·authenticated에 테이블 권한을 주지 않는다', () => {
    expect(sql).toContain('alter table public.plan_shares enable row level security;');
    expect(sql).toContain('alter table public.plan_share_editors enable row level security;');
    expect(sql).toContain(
      'revoke all on table public.plan_shares, public.plan_share_editors from public, anon, authenticated;',
    );
    expect(sql).not.toMatch(/create policy/);
    expect(sql).not.toMatch(/grant [^;]* on table [^;]* to [^;]*(anon|authenticated)/);
  });

  it('함수마다 search_path 비움·revoke(public·anon·authenticated)가 있고, 클라이언트 rpc 이름과 같다', () => {
    const names = [...sql.matchAll(/create or replace function (public\.\w+)\(/g)].map((match) => match[1]);

    expect(names).toEqual([
      'public.ridgeline_new_share_token',
      ...SHARE_FUNCTIONS.map((fn) => `public.${fn.rpc}`),
    ]);

    for (const name of names) {
      const block = readFunctionBlock(sql, name ?? '');

      expect(readFunctionHeader(block)).toContain("set search_path = ''");
      expect(sql).toMatch(
        new RegExp(
          `revoke all on function ${(name ?? '').replace('.', '\\.')}\\([^)]*\\) from public, anon, authenticated;`,
        ),
      );
    }
  });

  it('클라이언트가 부르는 함수는 security definer, 토큰 만들기는 내부용(security invoker, grant 없음)', () => {
    for (const fn of SHARE_FUNCTIONS) {
      expect(readFunctionHeader(readFunctionBlock(sql, `public.${fn.rpc}`))).toContain('security definer');
    }

    expect(readFunctionHeader(readFunctionBlock(sql, 'public.ridgeline_new_share_token'))).toContain(
      'security invoker',
    );
    expect(sql).not.toMatch(/grant execute on function public\.ridgeline_new_share_token/);
  });

  it('anon에 execute를 주는 함수는 링크 열기 하나뿐이다', () => {
    const grants = [...sql.matchAll(/grant execute on function public\.(\w+)\(([^)]*)\) to ([^;]+);/g)];
    const anonGrants = grants.filter((grant) => /\banon\b/.test(grant[3] ?? '')).map((grant) => grant[1]);

    expect(anonGrants).toEqual([CloudRpc.OPEN_SHARED_PLAN]);

    for (const fn of SHARE_FUNCTIONS) {
      const roles = fn.isPublic ? 'anon, authenticated, service_role' : 'authenticated, service_role';

      expect(sql).toContain(`grant execute on function public.${fn.rpc}${fn.signature} to ${roles};`);
    }
  });

  it('오류 코드는 클라이언트 분류와 같고, 토큰을 오류에 넣지 않는다', () => {
    expect(sql).toContain(`message = '${SUBSCRIPTION_REQUIRED_MESSAGE}'`);
    expect(sql).toContain(`message = '${SHARE_FORBIDDEN_MESSAGE}'`);
    expect(sql).toContain("errcode = '22023', message = 'RIDGELINE_INVALID_PLAN'");
    expect(sql).not.toMatch(/raise [^;]*p_token/);
    expect(sql).not.toMatch(/detail = [^;]*token/);
    expect(sql).not.toMatch(/raise (notice|log|info|warning)/);
  });

  it('공유 켜기는 구독자 또는 베타 개방만 (끄기는 검사 전에 처리)', () => {
    const block = readFunctionBlock(sql, `public.${CloudRpc.SET_PLAN_SHARE}`);
    const lockIndex = block.indexOf('where s.owner_id = v_uid and s.plan_id = p_plan_id\n  for update;');
    const offIndex = block.indexOf('if not v_wants_view and not v_wants_edit then');
    const checkIndex = block.indexOf(
      'if v_is_enabling and not (public.ridgeline_is_subscriber(v_uid) or public.ridgeline_is_beta_open()) then',
    );

    expect(lockIndex).toBeGreaterThan(0);
    expect(offIndex).toBeGreaterThan(lockIndex);
    expect(checkIndex).toBeGreaterThan(offIndex);
    expect(block).toContain('if v_uid is null');
    expect(block).toContain(
      'not exists (select 1 from public.plans as p where p.user_id = v_uid and p.id = p_plan_id)',
    );
    expect(block).toContain('delete from public.plan_share_editors as e where e.share_id = v_share_id;');
  });

  it('구독이 끝난 주인도 링크를 하나씩 끌 수 있다: 새로 켜는 것이 있을 때만 구독을 검사한다', () => {
    const block = readFunctionBlock(sql, `public.${CloudRpc.SET_PLAN_SHARE}`);

    expect(block).toContain('v_has_share := found;');
    expect(block).toMatch(
      /v_is_enabling := not v_has_share\s+or v_rotate\s+or \(v_wants_view and v_share\.view_token is null\)\s+or \(v_wants_edit and v_share\.edit_token is null\);/,
    );
    expect(block.match(/ridgeline_is_subscriber/g)).toHaveLength(1);
  });
  it('열기: 형식 검사 먼저, 편집자 한도, 돌려주는 열에 owner_id·토큰·편집자 정보가 없다', () => {
    const block = readFunctionBlock(sql, `public.${CloudRpc.OPEN_SHARED_PLAN}`);
    const header = readFunctionHeader(block);

    expect(block).toContain("if p_token is null or p_token !~ '^[0-9a-f]{64}$' then");
    expect(block).toContain(`if v_editor_count >= ${PLAN_SHARE_EDITOR_LIMIT} then`);
    expect(block).toContain(`v_role := '${PlanShareRole.EDIT}'`);
    expect(block).toContain(`v_role text := '${PlanShareRole.VIEW}'`);
    expect(header).toContain('(p_token text, p_join boolean default false)');
    expect(header).toMatch(
      /returns table \(\s*data jsonb,\s*updated_at timestamptz,\s*role text,\s*needs_login boolean,\s*is_editor_full boolean,\s*is_owner boolean,\s*can_join boolean\s*\)/,
    );
    const returned = header.slice(header.indexOf('returns table'), header.indexOf('language'));

    expect(returned).not.toMatch(/owner_id|token|user_id|email/);
  });

  it('열기: 편집자 등록은 p_join일 때만 (옵트인), 옛 시그니처는 지운다', () => {
    const block = readFunctionBlock(sql, `public.${CloudRpc.OPEN_SHARED_PLAN}`);
    const fullIndex = block.indexOf(`if v_editor_count >= ${PLAN_SHARE_EDITOR_LIMIT} then`);
    const joinIndex = block.indexOf('elsif not coalesce(p_join, false) then');
    const insertIndex = block.indexOf('insert into public.plan_share_editors');

    expect(fullIndex).toBeGreaterThan(0);
    expect(joinIndex).toBeGreaterThan(fullIndex);
    expect(insertIndex).toBeGreaterThan(joinIndex);
    expect(block).toContain('v_can_join := true;');
    expect(sql).toContain('drop function if exists public.ridgeline_open_shared_plan(text);');
    expect(sql).not.toMatch(/grant execute on function public\.ridgeline_open_shared_plan\(text\)/);
  });

  it('공유 저장: 편집자·주인만, 계획 모양만 받고, id·updatedAt은 서버가 정하고 createdAt은 지킨다', () => {
    const block = readFunctionBlock(sql, `public.${CloudRpc.SAVE_SHARED_PLAN}`);

    expect(block).toContain('if v_uid is null or p_token is null');
    expect(block).toContain("pg_catalog.jsonb_typeof(p_data) is distinct from 'object'");
    expect(block).toContain("pg_catalog.jsonb_typeof(p_data -> 'name') is distinct from 'string'");
    expect(block).toContain("pg_catalog.jsonb_typeof(p_data -> 'mountain') is distinct from 'object'");
    expect(block).toContain("pg_catalog.jsonb_typeof(p_data -> 'path') is distinct from 'array'");
    expect(block).toContain("pg_catalog.jsonb_typeof(p_data -> 'waypoints') is distinct from 'array'");
    expect(block).toContain("'id', v_share.plan_id,");
    expect(block).toContain(
      `'updatedAt', pg_catalog.to_char(v_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
    );
    expect(block).toContain(
      "when p.data ? 'createdAt' then pg_catalog.jsonb_build_object('createdAt', p.data -> 'createdAt')",
    );
    expect(block).toContain('updated_at = v_now');
    expect(block).toContain(
      'from public.plan_share_editors as e where e.share_id = v_share.id and e.user_id = v_uid',
    );
  });

  it('공유 저장은 공유 행을 for share로 잠가 끄기·새로 만들기와 겹치지 않게 한다', () => {
    const block = readFunctionBlock(sql, `public.${CloudRpc.SAVE_SHARED_PLAN}`);

    expect(block).toMatch(/where s\.edit_token = p_token\s+for share;/);
  });

  it('목록·상태는 편집자 신원을 돌려주지 않는다 (인원 수만)', () => {
    const listHeader = readFunctionHeader(readFunctionBlock(sql, `public.${CloudRpc.LIST_SHARED_PLANS}`));
    const statusHeader = readFunctionHeader(readFunctionBlock(sql, `public.${CloudRpc.GET_PLAN_SHARE}`));

    expect(listHeader).toMatch(
      /returns table \(\s*edit_token text,\s*plan_name text,\s*mountain_name text,\s*updated_at timestamptz\s*\)/,
    );
    expect(statusHeader).toMatch(
      /returns table \(\s*view_token text,\s*edit_token text,\s*editor_count integer\s*\)/,
    );
    expect(readFunctionBlock(sql, `public.${CloudRpc.LIST_SHARED_PLANS}`)).toContain('limit 50;');
  });

  it('공유받은 목록은 요약만: 계획 전체(data)를 돌려주지 않고 이름은 200자로 자른다', () => {
    const block = readFunctionBlock(sql, `public.${CloudRpc.LIST_SHARED_PLANS}`);
    const selected = block.slice(block.indexOf('select'), block.indexOf('from public.plan_share_editors'));

    expect(selected).not.toMatch(/p\.data\s*,/);
    expect(selected).toContain("pg_catalog.left(p.data ->> 'name', 200)");
    expect(selected).toContain("pg_catalog.left(p.data -> 'mountain' ->> 'name', 200)");
    expect(sql).toContain('drop function if exists public.ridgeline_list_shared_plans();');
  });

  it('plans의 기존 RLS·트리거는 건드리지 않는다', () => {
    expect(sql).not.toMatch(/(create|drop) (policy|trigger)[^;]*public\.plans\b/);
    expect(sql).not.toMatch(/alter table public\.plans\b/);
  });

  it('머리 주석에 운영자용 공유 끄기 SQL과 적용 순서를 적는다', () => {
    const header = raw.slice(0, raw.indexOf('create table'));

    expect(header).toContain(
      "delete from public.plan_shares where owner_id = '<사용자 id>' and plan_id = '<계획 id>';",
    );
    expect(header).toContain('0001_Init.sql·0002_Subscription.sql·0003_BetaAccess.sql 뒤에 적용한다');
  });
});
