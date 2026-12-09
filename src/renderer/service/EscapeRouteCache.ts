import type { EscapeTiming } from '@shared/domain/route/EscapeRouteTiming';

/** 등산로 끝 노드 고도 캐시 최대 개수 (노드 좌표는 id마다 고정이라 고도도 바뀌지 않는다) */
const MAX_CACHED_NODE_ELEVATIONS = 5000;
/** 탈출로 시간·하강 캐시 최대 개수 */
const MAX_CACHED_TIMINGS = 500;

/** 크기 제한이 있는 맵: 가득 차면 가장 먼저 넣은 값을 버린다 */
export class BoundedCache<T> {
  private readonly entries = new Map<string, T>();

  private readonly maxSize: number;

  constructor(maxSize: number) {
    this.maxSize = maxSize;
  }

  get = (key: string): T | undefined => this.entries.get(key);

  has = (key: string): boolean => this.entries.has(key);

  set = (key: string, value: T): void => {
    if (!this.entries.has(key) && this.entries.size >= this.maxSize) {
      const oldest = this.entries.keys().next().value;

      if (oldest !== undefined) {
        this.entries.delete(oldest);
      }
    }

    this.entries.set(key, value);
  };

  clear = (): void => {
    this.entries.clear();
  };
}

/**
 * 탈출로 분석(F28)의 고도 캐시 — 계정과 무관한 지형 값이라 로그아웃해도 비우지 않는다.
 * 서비스와 따로 두어 테스트가 서비스 내부를 건드리지 않고 비울 수 있다
 */
export const escapeRouteCache = {
  /** 노드 id → 고도 (m) */
  nodeElevations: new BoundedCache<number>(MAX_CACHED_NODE_ELEVATIONS),
  /** 탈출로 키 → 시간·하강 (고도 결측 없이 계산한 것만) */
  timings: new BoundedCache<EscapeTiming>(MAX_CACHED_TIMINGS),
};
