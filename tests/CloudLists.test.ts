import { describe, expect, it } from 'vitest';
import { selectPlansToImport } from '@shared/cloud/PlanMerge';
import { FAVORITE_LIMIT, RECENT_LIMIT, isFavoriteLimitReached, touchRecent } from '@shared/cloud/RecentList';
import type { RecentEntry } from '@shared/cloud/RecentList';
import type { Mountain } from '@shared/model/Mountain';
import type { RoutePlan } from '@shared/model/RoutePlan';

const createMountain = (id: string): Mountain => ({
  id,
  name: id,
  elevation: 500,
  region: '',
  summit: { lng: 127, lat: 37 },
});

const createEntry = (id: string, minute: number): RecentEntry => ({
  mountain: createMountain(id),
  viewedAt: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(),
});

const NOW = '2026-02-01T00:00:00.000Z';

describe('touchRecent', () => {
  it('한도 상수', () => {
    expect(RECENT_LIMIT).toBe(20);
    expect(FAVORITE_LIMIT).toBe(100);
  });

  it('새 산을 맨 앞에 넣는다', () => {
    const list = [createEntry('a', 2), createEntry('b', 1)];
    const result = touchRecent(list, createMountain('c'), NOW);

    expect(result.list.map((entry) => entry.mountain.id)).toEqual(['c', 'a', 'b']);
    expect(result.list[0]?.viewedAt).toBe(NOW);
    expect(result.removedIds).toEqual([]);
  });

  it('같은 산은 하나로 합치고 시각을 갱신해 맨 앞으로 옮긴다', () => {
    const list = [createEntry('a', 3), createEntry('b', 2), createEntry('c', 1)];
    const result = touchRecent(list, createMountain('b'), NOW);

    expect(result.list.map((entry) => entry.mountain.id)).toEqual(['b', 'a', 'c']);
    expect(result.list[0]?.viewedAt).toBe(NOW);
    expect(result.removedIds).toEqual([]);
  });

  it('입력에 같은 id가 여럿이면 앞의 것만 남긴다', () => {
    const list = [createEntry('a', 3), createEntry('b', 2), createEntry('a', 1)];
    const result = touchRecent(list, createMountain('c'), NOW);

    expect(result.list.map((entry) => entry.mountain.id)).toEqual(['c', 'a', 'b']);
    expect(result.removedIds).toEqual([]);
  });

  it('20개를 넘으면 오래된 것을 자르고 잘린 id를 알려 준다', () => {
    const list = Array.from({ length: 21 }, (_, i) => createEntry(`m${i}`, 100 - i));
    const result = touchRecent(list, createMountain('new'), NOW);

    expect(result.list).toHaveLength(RECENT_LIMIT);
    expect(result.list[0]?.mountain.id).toBe('new');
    expect(result.list.at(-1)?.mountain.id).toBe('m18');
    expect(result.removedIds).toEqual(['m19', 'm20']);
  });

  it('입력 배열을 변경하지 않는다', () => {
    const list = [createEntry('a', 2), createEntry('b', 1)];
    const snapshot = structuredClone(list);

    touchRecent(list, createMountain('b'), NOW);

    expect(list).toEqual(snapshot);
  });

  it('GPX 임시 산은 기록하지 않는다', () => {
    const list = [createEntry('a', 2)];
    const result = touchRecent(list, createMountain('gpx-1'), NOW);

    expect(result.list.map((entry) => entry.mountain.id)).toEqual(['a']);
    expect(result.list).not.toBe(list);
    expect(result.removedIds).toEqual([]);
  });

  it('즐겨찾기 한도 판정', () => {
    expect(isFavoriteLimitReached(99)).toBe(false);
    expect(isFavoriteLimitReached(100)).toBe(true);
  });
});

const createPlan = (id: string, updatedAt: string): RoutePlan => ({
  id,
  name: id,
  mountain: createMountain('m'),
  waypoints: [],
  path: [],
  departure: '2026-01-01T00:00:00.000Z',
  memo: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt,
});

const at = (day: number): string => new Date(Date.UTC(2026, 0, day)).toISOString();

const idsOf = (plans: RoutePlan[]): string[] => plans.map((plan) => plan.id);

describe('selectPlansToImport', () => {
  it('서버에 없는 계획은 올린다', () => {
    const result = selectPlansToImport([createPlan('a', at(1)), createPlan('b', at(2))], []);

    expect(idsOf(result.toUpload)).toEqual(['b', 'a']);
    expect(result.skippedCount).toBe(0);
  });

  it('서버에 같은 id가 있으면 로컬이 엄격히 더 최신일 때만 올린다', () => {
    const local = [createPlan('newer', at(5)), createPlan('same', at(3)), createPlan('older', at(1))];
    const remote = [createPlan('newer', at(4)), createPlan('same', at(3)), createPlan('older', at(2))];
    const result = selectPlansToImport(local, remote);

    expect(idsOf(result.toUpload)).toEqual(['newer']);
    expect(result.skippedCount).toBe(2);
  });

  it('날짜를 해석할 수 없으면 건너뛴다', () => {
    const local = [createPlan('bad', 'not-a-date'), createPlan('remote-bad', at(5))];
    const remote = [createPlan('remote-bad', 'nope')];
    const result = selectPlansToImport(local, remote);

    expect(result.toUpload).toEqual([]);
    expect(result.skippedCount).toBe(2);
  });

  it('한도를 넘는 새 계획은 최신 것부터 채우고 나머지는 건너뛴다', () => {
    const remote = [createPlan('r1', at(1)), createPlan('r2', at(1))];
    const local = [
      createPlan('n1', at(10)),
      createPlan('n2', at(12)),
      createPlan('n3', at(11)),
      createPlan('r1', at(9)),
    ];
    const result = selectPlansToImport(local, remote, 4);

    // r1 덮어쓰기는 개수를 늘리지 않으므로 항상 올리고, 새 계획은 2자리만 남는다
    expect(idsOf(result.toUpload)).toEqual(['n2', 'n3', 'r1']);
    expect(result.skippedCount).toBe(1);
  });

  it('서버가 이미 한도면 덮어쓰기만 올린다', () => {
    const remote = [createPlan('r1', at(1)), createPlan('r2', at(1))];
    const result = selectPlansToImport([createPlan('r2', at(2)), createPlan('n1', at(3))], remote, 2);

    expect(idsOf(result.toUpload)).toEqual(['r2']);
    expect(result.skippedCount).toBe(1);
  });

  it('서버의 실제 행 수(remoteCount)가 주어지면 그 값으로 남은 자리를 계산한다', () => {
    const remote = [createPlan('r1', at(1)), createPlan('r2', at(1))];
    const local = [createPlan('n1', at(10)), createPlan('n2', at(12))];
    const result = selectPlansToImport(local, remote, 4, 3);

    expect(idsOf(result.toUpload)).toEqual(['n2']);
    expect(result.skippedCount).toBe(1);
  });

  it('로컬에 같은 id가 여럿이면 가장 최신 것 하나만 올린다', () => {
    const result = selectPlansToImport([createPlan('a', at(1)), createPlan('a', at(3))], []);

    expect(result.toUpload).toHaveLength(1);
    expect(result.toUpload[0]?.updatedAt).toBe(at(3));
    expect(result.skippedCount).toBe(1);
  });

  it('입력 배열을 변경하지 않는다', () => {
    const local = [createPlan('a', at(1)), createPlan('b', at(2))];
    const snapshot = structuredClone(local);

    selectPlansToImport(local, []);

    expect(local).toEqual(snapshot);
  });
});
