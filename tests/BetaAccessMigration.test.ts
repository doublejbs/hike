import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** 함수 본문(as $$ … $$)만 잘라 낸다 */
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

describe('0003_BetaAccess.sql (정적 검사 — 로컬 Postgres 없이 지킬 규칙)', () => {
  const sql = readFileSync(resolve('supabase/migrations/0003_BetaAccess.sql'), 'utf8');
  const subscriptionSql = readFileSync(resolve('supabase/migrations/0002_Subscription.sql'), 'utf8');
  const betaBlock = readFunctionBlock(sql, 'public.ridgeline_is_beta_open');
  const limitBlock = readFunctionBlock(sql, 'public.ridgeline_enforce_plan_limit');

  it('설정 테이블은 한 행(id = true 고정), beta_open 기본 true, 행은 멱등하게 넣는다', () => {
    expect(sql).toContain('create table if not exists public.app_settings (');
    expect(sql).toContain('id boolean primary key default true check (id),');
    expect(sql).toContain('beta_open boolean not null default true,');
    expect(sql).toContain('updated_at timestamptz not null default now()');
    expect(sql).toMatch(/insert into public\.app_settings \(id\)[\s\S]*?on conflict \(id\) do nothing;/);
  });

  it('authenticated는 select만, anon은 권한 없음, 쓰기는 클라이언트에 주지 않는다', () => {
    expect(sql).toContain('alter table public.app_settings enable row level security;');
    expect(sql).toContain('revoke all on table public.app_settings from public, anon, authenticated;');
    expect(sql).toContain('grant select on table public.app_settings to authenticated;');
    expect(sql).toContain('grant all on table public.app_settings to service_role;');
    expect(sql).toMatch(
      /create policy app_settings_select_authenticated[\s\S]*?for select[\s\S]*?to authenticated[\s\S]*?using \(true\);/,
    );
    expect(sql).not.toMatch(/grant [^;]*(insert|update|delete)[^;]* to (anon|authenticated)/);
    expect(sql).not.toMatch(/grant [^;]* to [^;]*anon/);
    expect(sql).not.toMatch(/create policy [^;]*to anon/);
  });

  it('베타 판정 함수: 행이 없거나 null이면 false, stable·security invoker·search_path 비움', () => {
    const header = readFunctionHeader(betaBlock);

    expect(header).toContain('returns boolean');
    expect(header).toContain('language sql');
    expect(header).toContain('stable');
    expect(header).toContain('security invoker');
    expect(header).toContain("set search_path = ''");
    expect(betaBlock).toContain(
      'coalesce((select s.beta_open from public.app_settings as s where s.id), false)',
    );
    expect(sql).toContain('revoke all on function public.ridgeline_is_beta_open() from public, anon;');
    expect(sql).toContain(
      'grant execute on function public.ridgeline_is_beta_open() to authenticated, service_role;',
    );
  });

  it('security definer 함수가 없다', () => {
    const headers = sql
      .split(/create or replace function /)
      .slice(1)
      .map((block) => block.slice(0, block.indexOf('as $$')));

    expect(headers).toHaveLength(2);

    for (const header of headers) {
      expect(header).not.toContain('security definer');
      expect(header).toContain("set search_path = ''");
    }
  });

  it('계획 한도: 구독자 또는 베타 개방이면 200, 아니면 3', () => {
    expect(limitBlock).toContain(
      'max_rows := case when public.ridgeline_is_subscriber(new.user_id) or public.ridgeline_is_beta_open() then 200 else 3 end;',
    );
    expect(readFunctionHeader(limitBlock)).toContain('security invoker');
    expect(sql).toContain('revoke all on function public.ridgeline_enforce_plan_limit() from public;');
    expect(sql).toContain(
      'revoke all on function public.ridgeline_enforce_plan_limit() from anon, authenticated;',
    );
  });

  it('계획 한도 함수는 한도 식만 빼고 0002 정의와 같다', () => {
    const original = readFunctionBlock(subscriptionSql, 'public.ridgeline_enforce_plan_limit');

    expect(original).not.toBe('');
    expect(limitBlock.replace(' or public.ridgeline_is_beta_open()', '')).toBe(original);
  });

  it('0002를 다시 실행하면 함수가 돌아간다는 안내, 베타 끄는 SQL, 행 삭제 금지 안내를 머리 주석에 둔다', () => {
    const header = sql.slice(0, sql.indexOf('create table'));

    expect(header).toContain('0002');
    expect(header).toContain('update public.app_settings set beta_open = false, updated_at = now();');
    expect(header).toContain(
      '끄기는 update로만 한다 (행을 지우면 마이그레이션 재실행 때 기본값 true로 다시 열린다)',
    );
  });
});
