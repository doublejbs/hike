/**
 * 데이터베이스 연결 제공 포트. 어댑터는 연결을 붙들지 않고 작업마다 getDatabase()로 받는다.
 * (브라우저가 연결을 닫아도 다음 작업에서 다시 열 수 있게) 테스트에서는 가짜 연결 타입으로 바꾼다.
 */
export interface DatabaseProvider<TDatabase = IDBDatabase> {
  /** 열린 연결 (없으면 연다). 열 수 없으면 reject */
  getDatabase: () => Promise<TDatabase>;
  /** 닫힌 것으로 확인된 연결을 버린다 (다음 getDatabase가 새로 연다) */
  invalidate: (database: TDatabase) => void;
}
