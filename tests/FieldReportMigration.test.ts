import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIMIT_EXCEEDED_MESSAGE } from '@shared/cloud/CloudErrorMessage';
import { FieldReportKind } from '@shared/report/FieldReportKind';
import {
  FIELD_REPORT_DAILY_LIMIT,
  FIELD_REPORT_NOTE_MAX_LENGTH,
  FIELD_REPORT_TTL_DAYS,
} from '@shared/report/FieldReportRules';
import { CloudRpc } from '@renderer/cloud/CloudRpc';
import { CloudTable } from '@renderer/cloud/CloudTable';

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

describe('0004_FieldReports.sql (정적 검사 — 로컬 Postgres 없이 지킬 규칙)', () => {
  const raw = readFileSync(resolve('supabase/migrations/0004_FieldReports.sql'), 'utf8');
  const sql = stripComments(raw);
  const listBlock = readFunctionBlock(sql, 'public.ridgeline_list_field_reports');
  const limitBlock = readFunctionBlock(sql, 'public.ridgeline_enforce_field_report_limit');
  const timesBlock = readFunctionBlock(sql, 'public.ridgeline_set_field_report_times');

  it('테이블은 멱등하게 만들고, 클라이언트와 같은 이름을 쓴다', () => {
    expect(sql).toContain(`create table if not exists public.${CloudTable.FIELD_REPORTS} (`);
    expect(sql).toContain('id uuid primary key default gen_random_uuid(),');
    expect(sql).toContain(
      'user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,',
    );
    expect(sql).toContain('created_at timestamptz not null default now(),');
    expect(sql).toContain(`expires_at timestamptz not null default now() + interval '${FIELD_REPORT_TTL_DAYS} days',`);
    expect(sql).not.toMatch(/create table public\./);
    expect(sql).not.toMatch(/create index (?!if not exists)/);

    // 트리거·정책은 지우고 다시 만든다 (create … if not exists가 없다)
    for (const [, name] of sql.matchAll(/create trigger (\w+)/g)) {
      expect(sql).toContain(`drop trigger if exists ${name} on public.field_reports;`);
    }

    for (const [, name] of sql.matchAll(/create policy (\w+)/g)) {
      expect(sql).toContain(`drop policy if exists ${name} on public.field_reports;`);
    }
  });

  it('check 제약: 종류 enum 값, 좌표·고도 범위, 메모 1–300자, 줄바꿈 외 제어문자 불가', () => {
    const kinds = Object.values(FieldReportKind)
      .map((kind) => `'${kind}'`)
      .join(', ');

    expect(sql).toContain(`check (kind in (${kinds}))`);
    expect(sql).toContain('check (lat between -90 and 90)');
    expect(sql).toContain('check (lng between -180 and 180)');
    expect(sql).toContain('check (elevation_m is null or elevation_m between -500 and 9000)');
    expect(sql).toContain(
      `check (char_length(note) between 1 and ${FIELD_REPORT_NOTE_MAX_LENGTH} and note = btrim(note, E' \\n\\t\\r'))`,
    );
    expect(sql).not.toContain('char_length(btrim(note))');
    expect(sql).toContain("check (note !~ '[\\u0001-\\u0009\\u000B-\\u001F\\u007F]')");
  });

  it('인덱스: (lat, lng)·(expires_at)·(user_id, created_at)', () => {
    expect(sql).toContain('on public.field_reports (lat, lng);');
    expect(sql).toContain('on public.field_reports (expires_at);');
    expect(sql).toContain('on public.field_reports (user_id, created_at);');
  });

  it('RLS 켬, anon에 테이블 권한 없음, authenticated는 본인 행 select·insert·delete만 (update 없음)', () => {
    expect(sql).toContain('alter table public.field_reports enable row level security;');
    expect(sql).toContain('revoke all on table public.field_reports from public, anon, authenticated;');
    expect(sql).toContain('grant select, insert, delete on table public.field_reports to authenticated;');
    expect(sql).not.toMatch(/grant [^;]* on table public\.field_reports to [^;]*anon/);
    expect(sql).not.toMatch(/grant [^;]*update[^;]* on table public\.field_reports/);
    expect(sql).not.toMatch(/create policy [^;]*to anon/);
    expect(sql).not.toMatch(/for update/);
    expect(sql).toMatch(
      /create policy field_reports_select_own on public\.field_reports for select to authenticated\s+using \(\(select auth\.uid\(\)\) = user_id\);/,
    );
    expect(sql).toMatch(
      /create policy field_reports_insert_own on public\.field_reports for insert to authenticated\s+with check \(\(select auth\.uid\(\)\) = user_id\);/,
    );
    expect(sql).toMatch(
      /create policy field_reports_delete_own on public\.field_reports for delete to authenticated\s+using \(\(select auth\.uid\(\)\) = user_id\);/,
    );
  });

  it('조회 함수: security definer + search_path 비움, anon·authenticated에 execute, 작성자 식별 열 없음', () => {
    const header = readFunctionHeader(listBlock);

    expect(listBlock).not.toBe('');
    expect(CloudRpc.LIST_FIELD_REPORTS).toBe('ridgeline_list_field_reports');
    expect(header).toContain('security definer');
    expect(header).toContain("set search_path = ''");
    expect(header).toContain('stable');
    expect(header).toContain('is_mine boolean');
    expect(header).not.toContain('user_id');
    expect(header).not.toMatch(/email|name text/);
    expect(listBlock).toContain('coalesce(r.user_id = (select auth.uid()), false) as is_mine');
    expect(listBlock).toContain('r.expires_at > now()');
    expect(listBlock).toContain('order by r.created_at desc');
    expect(listBlock).toContain('limit 500;');
    expect(listBlock).toContain('min_lat <= max_lat and min_lng <= max_lng');
    expect(listBlock).toContain('max_lat - min_lat <= 5.000000001');
    expect(listBlock).toContain('max_lng - min_lng <= 5.000000001');
    expect(sql).toMatch(/revoke all on function public\.ridgeline_list_field_reports\([^)]*\)\s+from public;/);
    expect(sql).toMatch(
      /grant execute on function public\.ridgeline_list_field_reports\([^)]*\)\s+to anon, authenticated, service_role;/,
    );
  });

  it('작성·만료 시각은 BEFORE INSERT 트리거가 서버 시각으로 덮어쓴다', () => {
    expect(timesBlock).toContain('new.created_at := now();');
    expect(timesBlock).toContain(`new.expires_at := now() + interval '${FIELD_REPORT_TTL_DAYS} days';`);
    expect(sql).toMatch(
      /create trigger field_reports_times\s+before insert on public\.field_reports\s+for each row execute function public\.ridgeline_set_field_report_times\(\);/,
    );
  });

  it('개수 제한: 최근 24시간 20건, 고정 오류 메시지(LIMIT_EXCEEDED)로 거부, 계정 단위 잠금', () => {
    expect(limitBlock).toContain("r.created_at > now() - interval '24 hours'");
    expect(limitBlock).toContain(`if recent_count >= ${FIELD_REPORT_DAILY_LIMIT} then`);
    expect(limitBlock).toContain("errcode = 'P0001'");
    expect(limitBlock).toContain(`message = '${LIMIT_EXCEEDED_MESSAGE}'`);
    expect(limitBlock).toContain('pg_catalog.pg_advisory_xact_lock(');
    expect(raw).toContain('READ COMMITTED');
    expect(raw).toContain('알려진 한계: 남아 있는 행만 센다');
    expect(sql).toMatch(
      /create trigger field_reports_row_limit\s+before insert on public\.field_reports\s+for each row execute function public\.ridgeline_enforce_field_report_limit\(\);/,
    );
  });

  it('트리거 함수는 security invoker·search_path 비움이고 클라이언트 역할이 직접 부를 수 없다', () => {
    for (const [name, block] of [
      ['public.ridgeline_set_field_report_times', timesBlock],
      ['public.ridgeline_enforce_field_report_limit', limitBlock],
    ] as const) {
      const header = readFunctionHeader(block);

      expect(header).toContain('security invoker');
      expect(header).toContain("set search_path = ''");
      expect(sql).toContain(`revoke all on function ${name}() from public, anon, authenticated;`);
    }

    // security definer는 조회 함수 하나뿐
    expect(sql.match(/security definer/g)).toHaveLength(1);
  });

  it('머리 주석에 제보 지우기 SQL이 있다', () => {
    const header = raw.slice(0, raw.indexOf('create table'));

    expect(header).toContain("delete from public.field_reports where id = '<제보 id>';");
  });
});
