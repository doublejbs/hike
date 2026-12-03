import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { DiskCache } from '../src/main/service/DiskCache';
import { PlanStore } from '../src/main/service/PlanStore';

const SUMMIT = { lng: 126.977, lat: 37.6588 };
const HOUR_MS = 60 * 60 * 1000;

const createPlan = (memo: string): RoutePlan => ({
  id: 'plan_1',
  name: '북한산 백운대',
  mountain: { id: 'bukhansan', name: '북한산', elevation: 836, region: '서울', summit: SUMMIT },
  waypoints: [SUMMIT],
  path: [{ ...SUMMIT, elevation: 836 }],
  departure: '2026-12-05T07:00:00+09:00',
  memo,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
});

const isNumber = (value: unknown): value is number => typeof value === 'number';

let directory = '';

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'ridgeline-test-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('PlanStore (데스크탑 계획 파일)', () => {
  it('같은 id의 동시 쓰기는 호출 순서대로 직렬화되어 마지막 내용이 최종본이 된다', async () => {
    const store = new PlanStore(directory);

    await Promise.all(Array.from({ length: 20 }, async (_, index) => store.write(createPlan(`v${index}`))));

    const saved = JSON.parse(await readFile(join(directory, 'plan_1.json'), 'utf-8')) as RoutePlan;

    expect(saved.memo).toBe('v19');
    expect((await readdir(directory)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('쓰기 직후의 삭제도 같은 순서로 처리된다 (삭제가 먼저 끝나 파일이 되살아나지 않는다)', async () => {
    const store = new PlanStore(directory);

    await Promise.all([store.write(createPlan('a')), store.remove('plan_1')]);
    expect(await store.readAll()).toEqual([]);

    await Promise.all([store.remove('plan_1'), store.write(createPlan('b'))]);
    expect(await store.readAll()).toMatchObject([{ memo: 'b' }]);
  });

  it('시작 시 쓰기 도중 남은 .tmp 파일을 정리하고, 계획 파일은 남긴다', async () => {
    await writeFile(join(directory, 'plan_1.json.0000.tmp'), '{', 'utf-8');
    await writeFile(join(directory, 'plan_2.json'), JSON.stringify(createPlan('keep')), 'utf-8');

    const store = new PlanStore(directory);

    // 정리가 끝난 뒤에 쓰기가 진행된다
    await store.write(createPlan('new'));

    expect((await readdir(directory)).sort()).toEqual(['plan_1.json', 'plan_2.json']);
  });

  it('디렉터리가 없어도 시작·목록이 실패하지 않는다', async () => {
    const store = new PlanStore(join(directory, 'missing'));

    expect(await store.readAll()).toEqual([]);
    await store.write(createPlan('created'));
    expect(await store.readAll()).toMatchObject([{ memo: 'created' }]);
  });
});

describe('DiskCache 신선도 (웹과 같은 판정)', () => {
  it('저장 시각이 미래인 항목은 미스', async () => {
    const cache = new DiskCache(directory);

    await cache.write('weather:1', 42);
    expect(await cache.read('weather:1', HOUR_MS, isNumber)).toBe(42);

    const [fileName] = await readdir(directory);
    const path = join(directory, fileName ?? '');

    await writeFile(path, JSON.stringify({ savedAt: Date.now() + HOUR_MS, value: 42 }), 'utf-8');
    expect(await cache.read('weather:1', 2 * HOUR_MS, isNumber)).toBeNull();
  });
});
