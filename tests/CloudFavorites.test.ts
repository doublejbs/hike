import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { FAVORITE_LIMIT, RECENT_LIMIT } from '@shared/cloud/RecentList';
import { createCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { loadFavorites, toggleFavorite } from '@renderer/cloud/FavoriteService';
import { loadRecent, recordRecentMountain } from '@renderer/cloud/RecentService';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { useFavoriteStore } from '@renderer/state/FavoriteStore';
import { useRecentStore } from '@renderer/state/RecentStore';
import { showToast } from '@renderer/state/ToastStore';
import { at, createFakeGateway, createMountainFixture } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));

const idsOfFavorites = (): string[] => useFavoriteStore.getState().favorites.map((mountain) => mountain.id);

describe('즐겨찾기', () => {
  let fake: ReturnType<typeof createFakeGateway>;

  beforeEach(() => {
    fake = createFakeGateway();
    resetUserData();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
    vi.mocked(showToast).mockClear();
  });

  afterEach(() => {
    setActiveCloudSession(null);
  });

  it('낙관적으로 먼저 추가한 뒤 서버에 upsert 한다', async () => {
    const pending = toggleFavorite(createMountainFixture('a'));

    expect(idsOfFavorites()).toEqual(['a']);

    await pending;

    expect(fake.operationsOf(CloudTable.FAVORITE_MOUNTAINS)).toEqual(['upsert']);
    expect(idsOfFavorites()).toEqual(['a']);
  });

  it('추가가 실패하면 되돌리고 한글 오류 토스트를 띄운다', async () => {
    fake.failNext('upsert', CloudErrorKind.NETWORK);

    await toggleFavorite(createMountainFixture('a'));

    expect(idsOfFavorites()).toEqual([]);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('네트워크'), ToastLevel.DANGER);
  });

  it('해제가 실패하면 원래 자리로 되돌린다', async () => {
    useFavoriteStore.getState().setFavorites(['a', 'b', 'c'].map((id) => createMountainFixture(id)));
    fake.failNext('delete', CloudErrorKind.UNKNOWN);

    const pending = toggleFavorite(createMountainFixture('b'));

    expect(idsOfFavorites()).toEqual(['a', 'c']);

    await pending;

    expect(idsOfFavorites()).toEqual(['a', 'b', 'c']);
    expect(showToast).toHaveBeenCalledWith('즐겨찾기를 해제하지 못했습니다.', ToastLevel.DANGER);
  });

  it(`${FAVORITE_LIMIT}개가 차면 추가를 막고 안내한다`, async () => {
    useFavoriteStore
      .getState()
      .setFavorites(Array.from({ length: FAVORITE_LIMIT }, (_, index) => createMountainFixture(`m${index}`)));

    await toggleFavorite(createMountainFixture('new'));

    expect(fake.calls).toEqual([]);
    expect(idsOfFavorites()).not.toContain('new');
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining(String(FAVORITE_LIMIT)),
      ToastLevel.WARNING,
    );
  });

  it('서버 한도 초과 오류도 같은 안내로 바꾸고 되돌린다', async () => {
    fake.failNext('upsert', CloudErrorKind.LIMIT_EXCEEDED);

    await toggleFavorite(createMountainFixture('a'));

    expect(idsOfFavorites()).toEqual([]);
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining(String(FAVORITE_LIMIT)),
      ToastLevel.WARNING,
    );
  });

  it('GPX 임시 산은 즐겨찾기하지 않는다', async () => {
    await toggleFavorite(createMountainFixture('gpx-123'));

    expect(fake.calls).toEqual([]);
    expect(idsOfFavorites()).toEqual([]);
  });

  it('처리 중인 산을 다시 누르면 무시한다', async () => {
    const first = toggleFavorite(createMountainFixture('a'));
    const second = toggleFavorite(createMountainFixture('a'));

    await Promise.all([first, second]);

    expect(fake.operationsOf(CloudTable.FAVORITE_MOUNTAINS)).toEqual(['upsert']);
    expect(idsOfFavorites()).toEqual(['a']);
  });

  it('해제 실패 롤백은 그 사이 바뀐 목록에서도 원래 이웃 앞에 되돌린다', async () => {
    useFavoriteStore.getState().setFavorites(['a', 'b', 'c'].map((id) => createMountainFixture(id)));

    const hold = fake.holdNext('delete');
    const pending = toggleFavorite(createMountainFixture('b'));

    // 해제 응답을 기다리는 동안 앞쪽에 새 항목 두 개가 추가됐다
    useFavoriteStore.getState().setFavorites(['x', 'y', 'a', 'c'].map((id) => createMountainFixture(id)));
    fake.failNext('delete', CloudErrorKind.NETWORK);
    hold.release();
    await pending;

    expect(idsOfFavorites()).toEqual(['x', 'y', 'a', 'b', 'c']);
  });

  it('계정이 바뀐 뒤 끝난 이전 토글은 새 계정의 처리 중 표시를 건드리지 않는다', async () => {
    const hold = fake.holdNext('upsert');
    const previous = toggleFavorite(createMountainFixture('a'));
    const nextFake = createFakeGateway();
    const nextHold = nextFake.holdNext('upsert');

    setActiveCloudSession(createCloudSession('user-2', nextFake.gateway));
    resetUserData();

    const next = toggleFavorite(createMountainFixture('a'));

    hold.release();
    await previous;

    // 새 계정의 토글이 아직 처리 중이므로 다시 누르면 무시돼야 한다
    await toggleFavorite(createMountainFixture('a'));
    nextHold.release();
    await next;

    expect(nextFake.operationsOf(CloudTable.FAVORITE_MOUNTAINS)).toEqual(['upsert']);
    expect(idsOfFavorites()).toEqual(['a']);
  });

  it('불러오는 동안 추가·해제한 변경은 응답에 덮이지 않는다', async () => {
    fake.setRows(CloudTable.FAVORITE_MOUNTAINS, [
      { mountain_id: 'a', mountain: createMountainFixture('a'), created_at: at(1) },
      { mountain_id: 'b', mountain: createMountainFixture('b'), created_at: at(2) },
    ]);

    const hold = fake.holdNext('select');
    const pending = loadFavorites();

    useFavoriteStore.getState().setFavorites([createMountainFixture('b')]);
    await toggleFavorite(createMountainFixture('b'));
    await toggleFavorite(createMountainFixture('new'));
    hold.release();
    await pending;

    expect(idsOfFavorites()).toEqual(['new', 'a']);
  });

  it('불러오기는 검증을 통과한 산만 최신순으로 담는다', async () => {
    fake.setRows(CloudTable.FAVORITE_MOUNTAINS, [
      { mountain_id: 'a', mountain: createMountainFixture('a'), created_at: at(1) },
      { mountain_id: 'x', mountain: { id: 'x' }, created_at: at(3) },
      { mountain_id: 'b', mountain: createMountainFixture('b'), created_at: at(2) },
    ]);

    await loadFavorites();

    expect(idsOfFavorites()).toEqual(['b', 'a']);
  });

  it('계정이 바뀐 뒤 도착한 응답은 버린다', async () => {
    fake.setRows(CloudTable.FAVORITE_MOUNTAINS, [
      { mountain_id: 'a', mountain: createMountainFixture('a'), created_at: at(1) },
    ]);

    const hold = fake.holdNext('select');
    const pending = loadFavorites();

    setActiveCloudSession(createCloudSession('user-2', createFakeGateway().gateway));
    hold.release();
    await pending;

    expect(idsOfFavorites()).toEqual([]);
  });
});

describe('최근 본 산', () => {
  let fake: ReturnType<typeof createFakeGateway>;

  beforeEach(() => {
    fake = createFakeGateway();
    resetUserData();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
    vi.mocked(showToast).mockClear();
  });

  afterEach(() => {
    setActiveCloudSession(null);
  });

  it(`${RECENT_LIMIT}개가 차도 upsert만 보낸다 (초과분은 서버 트리거가 지운다)`, async () => {
    const entries = Array.from({ length: RECENT_LIMIT }, (_, index) => ({
      mountain: createMountainFixture(`m${index + 1}`),
      viewedAt: at(RECENT_LIMIT - index),
    }));

    useRecentStore.getState().setEntries(entries);

    await recordRecentMountain(createMountainFixture('new'));

    expect(fake.operationsOf(CloudTable.RECENT_MOUNTAINS)).toEqual(['upsert']);

    const { entries: recent } = useRecentStore.getState();

    expect(recent).toHaveLength(RECENT_LIMIT);
    expect(recent[0]?.mountain.id).toBe('new');
  });

  it('첫 불러오기 전이거나 다른 기기에서 목록이 바뀌었어도 로컬 목록으로 서버 행을 지우지 않는다', async () => {
    // 서버에는 이미 20개, 로컬은 비어 있음 (첫 불러오기 전)
    fake.setRows(
      CloudTable.RECENT_MOUNTAINS,
      Array.from({ length: RECENT_LIMIT }, (_, index) => ({
        mountain_id: `s${index}`,
        mountain: createMountainFixture(`s${index}`),
        viewed_at: at(index + 1),
      })),
    );

    await recordRecentMountain(createMountainFixture('new'));

    expect(fake.operationsOf(CloudTable.RECENT_MOUNTAINS)).toEqual(['upsert']);
  });

  it('불러오는 동안 기록한 산은 응답에 덮이지 않고 맨 앞에 남는다', async () => {
    fake.setRows(CloudTable.RECENT_MOUNTAINS, [
      { mountain_id: 'a', mountain: createMountainFixture('a'), viewed_at: at(1) },
      { mountain_id: 'b', mountain: createMountainFixture('b'), viewed_at: at(2) },
    ]);

    const hold = fake.holdNext('select');
    const pending = loadRecent();

    // 서버 응답에는 이 기록이 반영되지 않았다 (기록 요청이 조회보다 늦게 처리됨)
    fake.failNext('upsert', CloudErrorKind.NETWORK);
    await recordRecentMountain(createMountainFixture('a'));
    hold.release();
    await pending;

    expect(useRecentStore.getState().entries.map((entry) => entry.mountain.id)).toEqual(['a', 'b']);
  });

  it('같은 산은 맨 앞으로 옮기고 시각만 갱신한다 (delete 없음, 서버에는 시각을 보내지 않는다)', async () => {
    useRecentStore.getState().setEntries([
      { mountain: createMountainFixture('a'), viewedAt: at(2) },
      { mountain: createMountainFixture('b'), viewedAt: at(1) },
    ]);

    await recordRecentMountain(createMountainFixture('b'));

    expect(fake.operationsOf(CloudTable.RECENT_MOUNTAINS)).toEqual(['upsert']);
    expect(useRecentStore.getState().entries.map((entry) => entry.mountain.id)).toEqual(['b', 'a']);

    const upsert = fake.calls[0]?.payload as {
      rows: Array<Record<string, unknown>>;
      conflictColumns: string[];
    };

    expect(upsert.conflictColumns).toEqual(['user_id', 'mountain_id']);
    expect(upsert.rows[0]).toEqual({ mountain_id: 'b', mountain: createMountainFixture('b') });
    // 시각은 서버 트리거가 now()로 정한다 (기기 시계가 어긋나도 방금 본 산이 정리되지 않게)
    expect(upsert.rows[0]).not.toHaveProperty('viewed_at');
  });

  it('GPX 임시 산은 기록하지 않는다', async () => {
    await recordRecentMountain(createMountainFixture('gpx-abc'));

    expect(fake.calls).toEqual([]);
    expect(useRecentStore.getState().entries).toEqual([]);
  });

  it('기록 실패는 조용히 무시한다', async () => {
    fake.failNext('upsert', CloudErrorKind.NETWORK);

    await recordRecentMountain(createMountainFixture('a'));

    expect(showToast).not.toHaveBeenCalled();
    expect(useRecentStore.getState().entries.map((entry) => entry.mountain.id)).toEqual(['a']);
  });

  it('로그인 세션이 없으면 아무것도 하지 않는다', async () => {
    setActiveCloudSession(null);

    await recordRecentMountain(createMountainFixture('a'));

    expect(useRecentStore.getState().entries).toEqual([]);
  });

  it('불러오기는 viewed_at 최신순으로 검증된 산만 담는다', async () => {
    fake.setRows(CloudTable.RECENT_MOUNTAINS, [
      { mountain_id: 'a', mountain: createMountainFixture('a'), viewed_at: at(1) },
      { mountain_id: 'b', mountain: createMountainFixture('b'), viewed_at: at(2) },
      { mountain_id: 'x', mountain: null, viewed_at: at(3) },
    ]);

    await loadRecent();

    expect(useRecentStore.getState().entries.map((entry) => entry.mountain.id)).toEqual(['b', 'a']);
  });
});
