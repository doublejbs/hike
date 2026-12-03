import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseProvider } from '@web/DatabaseProvider';
import { IndexedDbConnection } from '@web/IndexedDbConnection';
import {
  isConnectionClosedError,
  isQuotaExceededError,
  runWithQuotaRelief,
  runWithReconnect,
} from '@web/StorageRetry';
import { MAX_CACHE_ENTRIES, countExcessEntries } from '@web/CacheRecord';

const OPEN_TIMEOUT_MS = 3_000;

/** IDBOpenDBRequest 중 연결 클래스가 쓰는 부분만 흉내 낸다 */
class FakeOpenRequest {
  result: FakeDatabase | null = null;

  error: DOMException | null = null;

  transaction = null;

  onsuccess: (() => void) | null = null;

  onerror: (() => void) | null = null;

  onblocked: (() => void) | null = null;

  onupgradeneeded: (() => void) | null = null;

  succeed = (database: FakeDatabase) => {
    this.result = database;
    this.onsuccess?.();
  };

  fail = () => {
    this.error = new DOMException('열기 실패', 'UnknownError');
    this.onerror?.();
  };

  block = () => {
    this.onblocked?.();
  };
}

class FakeDatabase {
  isClosed = false;

  onclose: (() => void) | null = null;

  onversionchange: (() => void) | null = null;

  close = () => {
    this.isClosed = true;
  };
}

const createConnection = () => {
  const requests: FakeOpenRequest[] = [];
  const connection = new IndexedDbConnection({
    openRequest: () => {
      const request = new FakeOpenRequest();

      requests.push(request);

      return request as unknown as IDBOpenDBRequest;
    },
    timeoutMs: OPEN_TIMEOUT_MS,
  });

  return { connection, requests };
};

const asFake = (database: IDBDatabase): FakeDatabase => database as unknown as FakeDatabase;

describe('IndexedDbConnection (연결 제공·재연결)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('한 번 연 연결을 재사용한다', async () => {
    const { connection, requests } = createConnection();
    const first = connection.getDatabase();
    const second = connection.getDatabase();

    requests[0]?.succeed(new FakeDatabase());

    expect(await first).toBe(await second);
    expect(requests).toHaveLength(1);
  });

  it('브라우저가 연결을 닫으면(onclose) 다음 요청에서 다시 연다', async () => {
    const { connection, requests } = createConnection();
    const pending = connection.getDatabase();

    requests[0]?.succeed(new FakeDatabase());

    const first = asFake(await pending);

    first.onclose?.();

    const reopened = connection.getDatabase();

    expect(requests).toHaveLength(2);
    requests[1]?.succeed(new FakeDatabase());
    expect(await reopened).not.toBe(first);
  });

  it('다른 탭이 버전을 올리면(onversionchange) 연결을 닫고 캐시를 비운다', async () => {
    const { connection, requests } = createConnection();
    const pending = connection.getDatabase();

    requests[0]?.succeed(new FakeDatabase());

    const first = asFake(await pending);

    first.onversionchange?.();
    expect(first.isClosed).toBe(true);

    void connection.getDatabase();
    expect(requests).toHaveLength(2);
  });

  it('invalidate는 그 연결이 현재 연결일 때만 비우고 닫는다', async () => {
    const { connection, requests } = createConnection();
    const pending = connection.getDatabase();

    requests[0]?.succeed(new FakeDatabase());

    const first = await pending;

    connection.invalidate(first);
    expect(asFake(first).isClosed).toBe(true);

    void connection.getDatabase();
    expect(requests).toHaveLength(2);
  });

  it('blocked면 포기하지 않고 시간 제한 안에서 열릴 때까지 기다린다', async () => {
    const { connection, requests } = createConnection();
    const pending = connection.getDatabase();
    const database = new FakeDatabase();

    requests[0]?.block();
    await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS - 1);
    requests[0]?.succeed(database);

    expect(asFake(await pending)).toBe(database);
  });

  it('시간 제한이 지나면 실패하고, 뒤늦게 열린 연결은 바로 닫는다(누수 방지). 다음 요청은 새로 연다', async () => {
    const { connection, requests } = createConnection();
    const pending = connection.getDatabase();
    const assertion = expect(pending).rejects.toThrow('저장소를 여는 데 시간이 너무 오래 걸립니다.');

    requests[0]?.block();
    await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS);
    await assertion;

    const late = new FakeDatabase();

    requests[0]?.succeed(late);
    expect(late.isClosed).toBe(true);

    void connection.getDatabase();
    expect(requests).toHaveLength(2);
  });

  it('열기 오류·동기 예외는 실패로 돌려주고 다음 요청에서 다시 시도한다', async () => {
    const { connection, requests } = createConnection();
    const pending = connection.getDatabase();

    requests[0]?.fail();
    await expect(pending).rejects.toThrow();

    const throwing = new IndexedDbConnection({
      openRequest: () => {
        throw new DOMException('막힘', 'SecurityError');
      },
      timeoutMs: OPEN_TIMEOUT_MS,
    });

    await expect(throwing.getDatabase()).rejects.toThrow();
  });
});

/** 호출 순서대로 연결을 돌려주는 가짜 제공자 */
const createFakeProvider = () => {
  let generation = 0;
  const invalidated: number[] = [];
  const provider: DatabaseProvider<number> = {
    getDatabase: async () => {
      generation += 1;

      return generation;
    },
    invalidate: (database) => {
      invalidated.push(database);
    },
  };

  return { provider, invalidated };
};

describe('StorageRetry (재연결·용량 재시도 판단)', () => {
  it('오류 종류 판정', () => {
    expect(isConnectionClosedError(new DOMException('닫힘', 'InvalidStateError'))).toBe(true);
    expect(isConnectionClosedError(new Error('x'))).toBe(false);
    expect(isConnectionClosedError(null)).toBe(false);
    expect(isQuotaExceededError(new DOMException('가득', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaExceededError(new DOMException('닫힘', 'InvalidStateError'))).toBe(false);
  });

  it('닫힌 연결(InvalidStateError)이면 그 연결을 비우고 새 연결로 한 번 재시도한다', async () => {
    const { provider, invalidated } = createFakeProvider();
    const used: number[] = [];

    const result = await runWithReconnect(provider, async (database) => {
      used.push(database);

      if (database === 1) {
        throw new DOMException('닫힘', 'InvalidStateError');
      }

      return 'ok';
    });

    expect(result).toBe('ok');
    expect(used).toEqual([1, 2]);
    expect(invalidated).toEqual([1]);
  });

  it('재시도도 실패하면 던지고, 다른 오류는 재시도하지 않는다', async () => {
    const closed = createFakeProvider();
    let attempts = 0;

    await expect(
      runWithReconnect(closed.provider, async () => {
        attempts += 1;

        throw new DOMException('닫힘', 'InvalidStateError');
      }),
    ).rejects.toThrow('닫힘');
    expect(attempts).toBe(2);

    const other = createFakeProvider();

    attempts = 0;
    await expect(
      runWithReconnect(other.provider, async () => {
        attempts += 1;

        throw new Error('다른 오류');
      }),
    ).rejects.toThrow('다른 오류');
    expect(attempts).toBe(1);
    expect(other.invalidated).toEqual([]);
  });

  it('용량 초과면 공간을 비운 뒤 한 번 재시도하고, 다른 오류는 그대로 던진다', async () => {
    let attempts = 0;
    let relieved = 0;
    const relieve = async () => {
      relieved += 1;
    };

    await runWithQuotaRelief(async () => {
      attempts += 1;

      if (attempts === 1) {
        throw new DOMException('가득', 'QuotaExceededError');
      }
    }, relieve);
    expect([attempts, relieved]).toEqual([2, 1]);

    attempts = 0;
    await expect(
      runWithQuotaRelief(async () => {
        attempts += 1;

        throw new DOMException('가득', 'QuotaExceededError');
      }, relieve),
    ).rejects.toThrow('가득');
    expect([attempts, relieved]).toEqual([2, 2]);

    await expect(
      runWithQuotaRelief(async () => {
        throw new Error('기타');
      }, relieve),
    ).rejects.toThrow('기타');
    expect(relieved).toBe(2);
  });
});

describe('캐시 항목 수 상한', () => {
  it('상한(200)을 넘는 만큼만 지운다', () => {
    expect(MAX_CACHE_ENTRIES).toBe(200);
    expect(countExcessEntries(200)).toBe(0);
    expect(countExcessEntries(150)).toBe(0);
    expect(countExcessEntries(203)).toBe(3);
  });
});
