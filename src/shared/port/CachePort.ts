/** 캐시에서 읽은 값의 형식을 확인하는 타입 가드 */
export type CacheGuard<T> = (value: unknown) => value is T;

/**
 * 키-값 캐시 포트. 데스크탑은 userData 디스크 캐시, 웹은 IndexedDB(불가 시 메모리)가 구현한다.
 * 읽기·쓰기 실패는 캐시 미스·무시로 처리하고 던지지 않는다.
 */
export interface CachePort {
  /** 저장한 지 maxAgeMs가 지나지 않았고 guard를 통과한 값만 돌려준다 */
  read: <T>(key: string, maxAgeMs: number, guard: CacheGuard<T>) => Promise<T | null>;
  /** maxAgeMs는 만료 항목 정리에 쓴다 (구현이 무시해도 된다) */
  write: (key: string, value: unknown, maxAgeMs: number) => Promise<void>;
}
