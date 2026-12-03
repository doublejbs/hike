import type { CloudTable } from './CloudTable';

/** 테이블 한 행 (열 이름 → 값) */
export type CloudRow = Record<string, unknown>;

export interface CloudRowOrder {
  column: string;
  ascending: boolean;
}

/**
 * Supabase(PostgREST) 테이블 호출 포트. 저장소·동기화 로직은 이 인터페이스만 쓰고,
 * 테스트는 메모리 구현을 끼운다. RLS가 본인 행만 보여 주므로 user_id는 보내지 않는다.
 * 실패하면 분류된 CloudRequestError로 reject 한다 (원문 메시지는 담지 않는다).
 */
export interface CloudGateway {
  selectRows: (table: CloudTable, columns: readonly string[], order?: CloudRowOrder) => Promise<CloudRow[]>;
  /** conflictColumns: 기본 키 열 (user_id 포함, 값은 서버 기본값에 맡긴다) */
  upsertRows: (table: CloudTable, rows: CloudRow[], conflictColumns: readonly string[]) => Promise<void>;
  /** column 값이 values 중 하나인 행을 지운다. 없는 행이어도 성공 */
  deleteRows: (table: CloudTable, column: string, values: readonly string[]) => Promise<void>;
}
