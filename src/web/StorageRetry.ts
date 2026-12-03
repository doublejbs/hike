import type { DatabaseProvider } from './DatabaseProvider';

/** 닫힌 연결에 트랜잭션을 만들면 나는 오류 (DOMException 이름) */
const CONNECTION_CLOSED_ERROR_NAME = 'InvalidStateError';
/** 저장 공간 초과 (DOMException 이름) */
const QUOTA_EXCEEDED_ERROR_NAME = 'QuotaExceededError';

const hasErrorName = (error: unknown, name: string): boolean =>
  typeof error === 'object' && error !== null && 'name' in error && error.name === name;

/** 연결이 닫혀(브라우저 강제 종료·사이트 데이터 삭제·버전 변경) 작업할 수 없는 오류인지 */
export const isConnectionClosedError = (error: unknown): boolean =>
  hasErrorName(error, CONNECTION_CLOSED_ERROR_NAME);

export const isQuotaExceededError = (error: unknown): boolean =>
  hasErrorName(error, QUOTA_EXCEEDED_ERROR_NAME);

/**
 * 작업마다 연결을 받아 실행한다. 연결이 닫혀 있으면(InvalidStateError) 그 연결을 버리고 새로 열어 한 번만 재시도한다.
 * 다른 오류나 재시도 실패는 그대로 던진다.
 */
export const runWithReconnect = async <TDatabase, TResult>(
  provider: DatabaseProvider<TDatabase>,
  operation: (database: TDatabase) => Promise<TResult>,
): Promise<TResult> => {
  const database = await provider.getDatabase();

  try {
    return await operation(database);
  } catch (error) {
    if (!isConnectionClosedError(error)) {
      throw error;
    }

    provider.invalidate(database);

    return operation(await provider.getDatabase());
  }
};

/**
 * 저장 공간 초과(QuotaExceededError)면 relieve(예: 조회 캐시 비우기)로 공간을 만든 뒤 한 번만 재시도한다.
 * 다른 오류나 재시도 실패는 그대로 던진다.
 */
export const runWithQuotaRelief = async <TResult>(
  operation: () => Promise<TResult>,
  relieve: () => Promise<void>,
): Promise<TResult> => {
  try {
    return await operation();
  } catch (error) {
    if (!isQuotaExceededError(error)) {
      throw error;
    }

    await relieve();

    return operation();
  }
};
