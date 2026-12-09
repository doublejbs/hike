import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { SYSTEM_CLOCK } from '@shared/port/SystemClock';
import { PlanLibraryService } from '@shared/service/PlanLibraryService';
import { CloudRequestError } from '@renderer/cloud/CloudRequestError';
import { CloudPlanLibrary } from '@renderer/cloud/CloudPlanLibrary';
import { CloudMountainRepository } from '@renderer/cloud/CloudMountainRepository';
import { CloudPlanRepository } from '@renderer/cloud/CloudPlanRepository';
import { CloudSettingsRepository } from '@renderer/cloud/CloudSettingsRepository';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { at, createFakeGateway, createMountainFixture, createPlanFixture } from './CloudFakes';

describe('CloudPlanRepository', () => {
  it('readAll은 updated_at 내림차순으로 data 열의 원시 값을 돌려준다', async () => {
    const fake = createFakeGateway();
    const older = createPlanFixture('a', at(1));
    const newer = createPlanFixture('b', at(2));

    fake.setRows(CloudTable.PLANS, [
      { id: 'a', data: older, updated_at: at(1) },
      { id: 'b', data: newer, updated_at: at(2) },
    ]);

    const repository = new CloudPlanRepository(fake.gateway);

    expect(await repository.readAll()).toEqual([newer, older]);
    expect(fake.calls[0]).toMatchObject({
      operation: 'select',
      table: CloudTable.PLANS,
      payload: { order: { column: 'updated_at', ascending: false } },
    });
  });

  it('write는 user_id 없이 (user_id, id) 충돌 키로 upsert 하고 updated_at에 계획 시각을 넣는다', async () => {
    const fake = createFakeGateway();
    const plan = createPlanFixture('a', at(3));

    await new CloudPlanRepository(fake.gateway).write(plan);

    expect(fake.calls[0]).toEqual({
      operation: 'upsert',
      table: CloudTable.PLANS,
      payload: { rows: [{ id: 'a', data: plan, updated_at: at(3) }], conflictColumns: ['user_id', 'id'] },
    });
    expect(JSON.stringify(fake.calls)).not.toContain('"user_id":');
  });

  it('remove는 id로 delete 한다', async () => {
    const fake = createFakeGateway();

    await new CloudPlanRepository(fake.gateway).remove('a');

    expect(fake.calls[0]).toEqual({
      operation: 'delete',
      table: CloudTable.PLANS,
      payload: { column: 'id', values: ['a'] },
    });
  });

  it('PlanLibraryService를 거치면 깨진 행은 건너뛰고 updatedAt 내림차순으로 돌려준다', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.PLANS, [
      { id: 'a', data: createPlanFixture('a', at(1)), updated_at: at(1) },
      { id: 'broken', data: { id: 'broken' }, updated_at: at(5) },
      { id: 'garbage', data: 'garbage', updated_at: at(4) },
      { id: 'bad id!', data: createPlanFixture('bad id!', at(3)), updated_at: at(3) },
      { id: 'b', data: createPlanFixture('b', at(2)), updated_at: at(2) },
    ]);

    const library = new PlanLibraryService({
      repository: new CloudPlanRepository(fake.gateway),
      clock: SYSTEM_CLOCK,
    });
    const plans = await library.list();

    expect(plans.map((plan) => plan.id)).toEqual(['b', 'a']);
  });

  it('실패는 분류된 CloudRequestError로 그대로 reject 한다 (공유 오류 상태를 남기지 않는다)', async () => {
    const fake = createFakeGateway();
    const repository = new CloudPlanRepository(fake.gateway);

    fake.failNext('select', CloudErrorKind.NETWORK);

    await expect(repository.readAll()).rejects.toMatchObject({ kind: CloudErrorKind.NETWORK });
    expect(Object.keys(repository)).not.toContain('lastError');
    expect('takeLastError' in repository).toBe(false);
  });
});

describe('CloudPlanLibrary', () => {
  const createLibrary = (fake: ReturnType<typeof createFakeGateway>) =>
    new CloudPlanLibrary({
      repository: new CloudPlanRepository(fake.gateway),
      clock: { ...SYSTEM_CLOCK, now: () => Date.parse(at(20)) },
    });

  it('목록은 검증을 통과한 계획을 updatedAt 내림차순으로, 검증 전 원시 행 수와 함께 돌려준다', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.PLANS, [
      { id: 'a', data: createPlanFixture('a', at(1)), updated_at: at(1) },
      { id: 'broken', data: { id: 'broken' }, updated_at: at(5) },
      { id: 'b', data: createPlanFixture('b', at(2)), updated_at: at(2) },
    ]);

    const result = await createLibrary(fake).list();

    expect(result.plans.map((plan) => plan.id)).toEqual(['b', 'a']);
    expect(result.rawCount).toBe(3);
    expect(result.corruptedIds).toEqual(['broken']);
  });

  it('검증을 통과하지 못한 행은 id로 손상된 계획에 모은다 (id 형식이 틀린 행은 빠진다)', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.PLANS, [
      { id: 'a', data: createPlanFixture('a', at(1)), updated_at: at(1) },
      { id: 'shape-only', data: { name: '이름', mountain: {}, path: [], waypoints: [] }, updated_at: at(4) },
      { id: 'garbage', data: 'garbage', updated_at: at(3) },
      { id: 'bad id!', data: null, updated_at: at(2) },
    ]);

    const result = await createLibrary(fake).list();

    expect(result.plans.map((plan) => plan.id)).toEqual(['a']);
    expect(result.corruptedIds).toEqual(['shape-only', 'garbage']);
    expect(result.rawCount).toBe(4);
    expect(fake.calls[0]?.payload.columns).toEqual(['id', 'data']);
  });

  it('목록을 읽지 못하면 빈 목록 대신 분류된 오류로 reject 한다', async () => {
    const fake = createFakeGateway();

    fake.failNext('select', CloudErrorKind.NETWORK);

    await expect(createLibrary(fake).list()).rejects.toBeInstanceOf(CloudRequestError);
  });

  it('동시에 읽을 때 한쪽의 실패가 다른 쪽의 성공으로 지워지지 않는다', async () => {
    const fake = createFakeGateway();
    const library = createLibrary(fake);

    fake.setRows(CloudTable.PLANS, [{ id: 'a', data: createPlanFixture('a', at(1)), updated_at: at(1) }]);

    const hold = fake.holdNext('select');
    const first = library.list();
    const second = await library.list();

    fake.failNext('select', CloudErrorKind.NETWORK);
    hold.release();

    await expect(first).rejects.toMatchObject({ kind: CloudErrorKind.NETWORK });
    expect(second.plans.map((plan) => plan.id)).toEqual(['a']);
  });

  it('저장은 updatedAt을 지금으로 바꾸고, 실패 분류(한도 초과)를 그대로 전달한다', async () => {
    const fake = createFakeGateway();
    const library = createLibrary(fake);

    expect((await library.save(createPlanFixture('a', at(1)))).updatedAt).toBe(at(20));

    fake.failNext('upsert', CloudErrorKind.LIMIT_EXCEEDED);

    await expect(library.save(createPlanFixture('b'))).rejects.toMatchObject({
      kind: CloudErrorKind.LIMIT_EXCEEDED,
    });
  });

  it('삭제 실패 분류(인증 만료)를 그대로 전달하고, 잘못된 id는 요청하지 않는다', async () => {
    const fake = createFakeGateway();
    const library = createLibrary(fake);

    fake.failNext('delete', CloudErrorKind.AUTH_EXPIRED);

    await expect(library.remove('a')).rejects.toMatchObject({ kind: CloudErrorKind.AUTH_EXPIRED });
    await expect(library.remove('bad id!')).rejects.not.toBeInstanceOf(CloudRequestError);
    expect(fake.operationsOf(CloudTable.PLANS)).toEqual(['delete']);
  });

  it('가져오기용 저장은 updatedAt을 보존한다', async () => {
    const fake = createFakeGateway();

    await createLibrary(fake).importPlan(createPlanFixture('a', at(3)));

    expect(fake.calls[0]?.payload).toMatchObject({ rows: [{ id: 'a', updated_at: at(3) }] });
  });
});

describe('CloudMountainRepository', () => {
  it('즐겨찾기는 created_at 내림차순, 검증을 통과한 산만 돌려준다', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.FAVORITE_MOUNTAINS, [
      { mountain_id: 'a', mountain: createMountainFixture('a'), created_at: at(1) },
      {
        mountain_id: 'bad',
        mountain: { id: 'bad', name: '', elevation: 1, region: '', summit: { lng: 0, lat: 0 } },
        created_at: at(3),
      },
      { mountain_id: 'b', mountain: createMountainFixture('b'), created_at: at(2) },
      { mountain_id: 'gpx-1', mountain: createMountainFixture('gpx-1'), created_at: at(4) },
    ]);

    const favorites = await new CloudMountainRepository(fake.gateway).listFavorites();

    expect(favorites.map((mountain) => mountain.id)).toEqual(['b', 'a']);
  });

  it('즐겨찾기 추가는 알려진 필드만 담아 (user_id, mountain_id)로 upsert 한다', async () => {
    const fake = createFakeGateway();
    const mountain = { ...createMountainFixture('a'), extra: 'x'.repeat(5000) };

    await new CloudMountainRepository(fake.gateway).addFavorite(mountain);

    expect(fake.calls[0]).toEqual({
      operation: 'upsert',
      table: CloudTable.FAVORITE_MOUNTAINS,
      payload: {
        rows: [{ mountain_id: 'a', mountain: createMountainFixture('a') }],
        conflictColumns: ['user_id', 'mountain_id'],
      },
    });
  });

  it('최근 본 산은 viewed_at 내림차순으로 읽는다', async () => {
    const fake = createFakeGateway();
    const repository = new CloudMountainRepository(fake.gateway);

    fake.setRows(CloudTable.RECENT_MOUNTAINS, [
      { mountain_id: 'a', mountain: createMountainFixture('a'), viewed_at: at(1) },
      { mountain_id: 'b', mountain: createMountainFixture('b'), viewed_at: at(2) },
      { mountain_id: 'c', mountain: createMountainFixture('c'), viewed_at: 42 },
    ]);

    const recent = await repository.listRecent();

    expect(recent).toEqual([
      { mountain: createMountainFixture('b'), viewedAt: at(2) },
      { mountain: createMountainFixture('a'), viewedAt: at(1) },
    ]);
    expect(fake.operationsOf(CloudTable.RECENT_MOUNTAINS)).toEqual(['select']);
  });

  it('최근 본 산 기록은 viewed_at 없이 upsert 한다 (시각은 서버 트리거가 now()로 정한다)', async () => {
    const fake = createFakeGateway();

    await new CloudMountainRepository(fake.gateway).upsertRecent(createMountainFixture('a'));

    expect(fake.calls[0]).toEqual({
      operation: 'upsert',
      table: CloudTable.RECENT_MOUNTAINS,
      payload: {
        rows: [{ mountain_id: 'a', mountain: createMountainFixture('a') }],
        conflictColumns: ['user_id', 'mountain_id'],
      },
    });
  });
});

describe('CloudSettingsRepository', () => {
  it('행이 없으면 null, 있으면 data 원시 값을 돌려준다', async () => {
    const fake = createFakeGateway();
    const repository = new CloudSettingsRepository(fake.gateway);

    expect(await repository.load()).toBeNull();

    fake.setRows(CloudTable.USER_SETTINGS, [{ data: { version: 1 } }]);

    expect(await repository.load()).toEqual({ version: 1 });
  });

  it('저장은 user_id 충돌 키로 data·updated_at을 upsert 한다', async () => {
    const fake = createFakeGateway();
    const data = { version: 1, visibility: {}, exaggeration: 1.3 };

    await new CloudSettingsRepository(fake.gateway).save(data);

    const payload = fake.calls[0]?.payload as {
      rows: Array<Record<string, unknown>>;
      conflictColumns: string[];
    };

    expect(payload.conflictColumns).toEqual(['user_id']);
    expect(payload.rows[0]?.data).toEqual(data);
    expect(typeof payload.rows[0]?.updated_at).toBe('string');
    expect(Object.keys(payload.rows[0] ?? {})).not.toContain('user_id');
  });
});

describe('마이그레이션 — 최근 본 산 시각은 서버 기준', () => {
  const sql = readFileSync(resolve('supabase/migrations/0001_Init.sql'), 'utf-8');

  it('recent_mountains에 BEFORE INSERT OR UPDATE 트리거로 viewed_at을 now()로 정한다', () => {
    expect(sql).toMatch(/new\.viewed_at\s*:=\s*now\(\)/);
    expect(sql).toMatch(/drop trigger if exists recent_mountains_viewed_at on public\.recent_mountains;/);
    expect(sql).toMatch(
      /create trigger recent_mountains_viewed_at\s+before insert or update on public\.recent_mountains/,
    );
  });
});
