import type { DatabaseProvider } from './DatabaseProvider';

const DATABASE_NAME = 'ridgeline';
/** 2: cache 스토어에 savedAt 인덱스 추가 (항목 수 상한 정리용) */
const DATABASE_VERSION = 2;

export const CACHE_STORE = 'cache';
export const PLAN_STORE = 'plans';
/** 캐시 레코드 만료 시각 인덱스 (만료 항목 정리용) */
export const CACHE_EXPIRY_INDEX = 'expiresAt';
/** 캐시 레코드 저장 시각 인덱스 (상한을 넘으면 오래된 것부터 정리) */
export const CACHE_SAVED_AT_INDEX = 'savedAt';

const UNAVAILABLE_MESSAGE = 'IndexedDB를 사용할 수 없습니다.';
const OPEN_FAILED_MESSAGE = '저장소를 열지 못했습니다.';
const OPEN_TIMEOUT_MESSAGE = '저장소를 여는 데 시간이 너무 오래 걸립니다.';

interface IndexedDbConnectionOptions {
  /** 열기 요청을 만든다 (예: `indexedDB.open(...)`). 테스트에서는 가짜 요청 */
  openRequest: () => IDBOpenDBRequest;
  /** 이 시간 안에 열리지 않으면(blocked 포함) 실패로 본다 (ms) */
  timeoutMs: number;
}

/** 없는 스토어·인덱스만 만든다 (버전 1에서 올라오는 경우 기존 스토어에 인덱스만 더한다) */
const upgradeDatabase = (database: IDBDatabase, transaction: IDBTransaction | null): void => {
  const cacheStore = database.objectStoreNames.contains(CACHE_STORE)
    ? transaction?.objectStore(CACHE_STORE)
    : database.createObjectStore(CACHE_STORE, { keyPath: 'key' });

  if (cacheStore && !cacheStore.indexNames.contains(CACHE_EXPIRY_INDEX)) {
    cacheStore.createIndex(CACHE_EXPIRY_INDEX, 'expiresAt');
  }

  if (cacheStore && !cacheStore.indexNames.contains(CACHE_SAVED_AT_INDEX)) {
    cacheStore.createIndex(CACHE_SAVED_AT_INDEX, 'savedAt');
  }

  if (!database.objectStoreNames.contains(PLAN_STORE)) {
    database.createObjectStore(PLAN_STORE, { keyPath: 'id' });
  }
};

/** 앱 데이터베이스 열기 요청 (스키마 업그레이드 포함). IndexedDB가 없으면 던진다 */
const openAppDatabaseRequest = (): IDBOpenDBRequest => {
  if (typeof indexedDB === 'undefined') {
    throw new Error(UNAVAILABLE_MESSAGE);
  }

  // 사파리 프라이빗 등 IndexedDB가 막힌 환경에서는 여기서 던질 수 있다
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

  request.onupgradeneeded = () => upgradeDatabase(request.result, request.transaction);

  return request;
};

/**
 * IndexedDB 연결 제공자. 연결을 한 번 열어 재사용하되, 브라우저가 닫거나(onclose: 강제 종료·사이트 데이터 삭제)
 * 다른 탭이 버전을 올리면(onversionchange) 캐시한 연결을 비워 다음 요청에서 다시 연다.
 * blocked여도 바로 포기하지 않고 timeoutMs 안에서 열릴 때까지 기다리며, 시간이 지난 뒤 열린 연결은 바로 닫는다(누수 방지).
 */
export class IndexedDbConnection implements DatabaseProvider {
  private readonly openRequest: () => IDBOpenDBRequest;

  private readonly timeoutMs: number;

  /** 여는 중이거나 열린 연결. 실패·닫힘이면 null로 비워 다음 요청이 다시 연다 */
  private current: Promise<IDBDatabase> | null = null;

  private currentDatabase: IDBDatabase | null = null;

  constructor({ openRequest, timeoutMs }: IndexedDbConnectionOptions) {
    this.openRequest = openRequest;
    this.timeoutMs = timeoutMs;
  }

  getDatabase = async (): Promise<IDBDatabase> => {
    const existing = this.current;

    if (existing) {
      return existing;
    }

    const opening = this.open();

    this.current = opening;

    try {
      return await opening;
    } catch (error) {
      // 실패한 열기를 붙들지 않아 다음 요청이 다시 연다
      if (this.current === opening) {
        this.current = null;
      }

      throw error;
    }
  };

  invalidate = (database: IDBDatabase): void => {
    this.release(database);
    database.close();
  };

  /** 그 연결이 현재 연결일 때만 비운다 (이미 다시 연 새 연결은 건드리지 않는다) */
  private release = (database: IDBDatabase): void => {
    if (this.currentDatabase === database) {
      this.currentDatabase = null;
      this.current = null;
    }
  };

  private watch = (database: IDBDatabase): void => {
    this.currentDatabase = database;
    database.onclose = () => this.release(database);
    // 다른 탭이 새 버전으로 올리려 하면 연결을 닫아 막지 않는다
    database.onversionchange = () => {
      database.close();
      this.release(database);
    };
  };

  private open = async (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      let request: IDBOpenDBRequest;

      try {
        request = this.openRequest();
      } catch (error) {
        reject(error instanceof Error ? error : new Error(UNAVAILABLE_MESSAGE));

        return;
      }

      let isSettled = false;
      const timer = setTimeout(() => {
        isSettled = true;
        reject(new Error(OPEN_TIMEOUT_MESSAGE));
      }, this.timeoutMs);

      request.onsuccess = () => {
        const database = request.result;

        if (isSettled) {
          // 시간 제한이 지나 메모리 저장소로 대체한 뒤 열렸다 — 쓰지 않으므로 바로 닫는다
          database.close();

          return;
        }

        isSettled = true;
        clearTimeout(timer);
        this.watch(database);
        resolve(database);
      };
      request.onerror = () => {
        if (isSettled) {
          return;
        }

        isSettled = true;
        clearTimeout(timer);
        reject(request.error ?? new Error(OPEN_FAILED_MESSAGE));
      };
      // 다른 탭의 이전 버전 연결이 닫히기를 기다린다 (시간 제한 안에서 success가 오면 그대로 쓴다)
      request.onblocked = () => undefined;
    });
}

/** 앱 데이터베이스(ridgeline) 연결 제공자 */
export const createAppDatabaseConnection = (timeoutMs: number): IndexedDbConnection =>
  new IndexedDbConnection({ openRequest: openAppDatabaseRequest, timeoutMs });

/** IDBRequest를 Promise로 감싼다 */
export const awaitRequest = async <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 요청이 실패했습니다.'));
  });

/** 트랜잭션 완료(commit)를 기다린다. 용량 초과(QuotaExceededError)도 여기서 reject 된다 */
export const awaitTransaction = async (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB 트랜잭션이 실패했습니다.'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('IndexedDB 트랜잭션이 중단되었습니다.'));
  });
