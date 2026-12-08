import type { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import type { Mountain } from '@shared/model/Mountain';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { CloudGateway, CloudRow, CloudRowOrder } from '@renderer/cloud/CloudGateway';
import { CloudRequestError } from '@renderer/cloud/CloudRequestError';
import type { CloudRpc } from '@renderer/cloud/CloudRpc';
import type { CloudTable } from '@renderer/cloud/CloudTable';

/** 가짜 게이트웨이가 기록한 호출 */
export interface GatewayCall {
  /** select · upsert · delete · insert · rpc */
  operation: string;
  /** rpc 호출이면 함수 이름 */
  table: CloudTable | CloudRpc;
  payload: Record<string, unknown>;
}

/** rpc 응답을 만드는 처리 (인자 → data) */
type RpcHandler = (args: Record<string, unknown>) => unknown;
/** insert 때 서버 기본값을 채우는 처리 (보낸 행 → 기본값 열) */
type InsertDefaults = (row: CloudRow) => CloudRow;

interface Hold {
  operation: string;
  promise: Promise<void>;
}

const SERVER_KEY_COLUMN = 'user_id';

const compareRows = (order: CloudRowOrder) => (a: CloudRow, b: CloudRow) => {
  const left = String(a[order.column] ?? '');
  const right = String(b[order.column] ?? '');

  return order.ascending ? left.localeCompare(right) : right.localeCompare(left);
};

const pickColumns = (row: CloudRow, columns: readonly string[]): CloudRow =>
  Object.fromEntries(
    columns.filter((column) => Object.hasOwn(row, column)).map((column) => [column, row[column]]),
  );

/**
 * 메모리 테이블로 동작하는 CloudGateway. 호출을 기록하고, 지정한 작업을 한 번 실패시키거나 붙잡아 둘 수 있다.
 * user_id는 서버 기본값이므로 충돌 키에서 제외하고 나머지 열로 같은 행을 찾는다.
 */
export const createFakeGateway = () => {
  const tables = new Map<CloudTable, CloudRow[]>();
  const calls: GatewayCall[] = [];
  const failures: Array<{ operation: string; error: CloudRequestError }> = [];
  const holds: Hold[] = [];
  const rpcHandlers = new Map<CloudRpc, RpcHandler>();
  const insertDefaults = new Map<CloudTable, InsertDefaults>();

  const takeFailure = (operation: string): CloudRequestError | null => {
    const index = failures.findIndex((failure) => failure.operation === operation);

    if (index < 0) {
      return null;
    }

    const [failure] = failures.splice(index, 1);

    return failure?.error ?? null;
  };

  const waitForHold = async (operation: string): Promise<void> => {
    const index = holds.findIndex((hold) => hold.operation === operation);

    if (index < 0) {
      return;
    }

    const [hold] = holds.splice(index, 1);

    await hold?.promise;
  };

  const runOperation = async (operation: string): Promise<void> => {
    await waitForHold(operation);

    const error = takeFailure(operation);

    if (error) {
      throw error;
    }
  };

  const gateway: CloudGateway = {
    selectRows: async (table, columns, order) => {
      calls.push({ operation: 'select', table, payload: { columns: [...columns], order } });
      await runOperation('select');

      const rows = [...(tables.get(table) ?? [])];

      if (order) {
        rows.sort(compareRows(order));
      }

      return rows.map((row) => pickColumns(row, columns));
    },
    upsertRows: async (table, rows, conflictColumns) => {
      calls.push({ operation: 'upsert', table, payload: { rows, conflictColumns: [...conflictColumns] } });
      await runOperation('upsert');

      const keyColumns = conflictColumns.filter((column) => column !== SERVER_KEY_COLUMN);
      const toKey = (row: CloudRow): string => keyColumns.map((column) => String(row[column])).join('|');
      const stored = [...(tables.get(table) ?? [])];

      for (const row of rows) {
        const index = stored.findIndex((existing) => toKey(existing) === toKey(row));

        if (index >= 0) {
          stored[index] = { ...stored[index], ...row };
        } else {
          stored.push({ ...row });
        }
      }

      tables.set(table, stored);
    },
    deleteRows: async (table, column, values) => {
      calls.push({ operation: 'delete', table, payload: { column, values: [...values] } });
      await runOperation('delete');
      tables.set(
        table,
        (tables.get(table) ?? []).filter((row) => !values.includes(String(row[column]))),
      );
    },
    insertRow: async (table, row, returning) => {
      calls.push({ operation: 'insert', table, payload: { row, returning: [...returning] } });
      await runOperation('insert');

      const stored = { ...(insertDefaults.get(table)?.(row) ?? {}), ...row };

      tables.set(table, [...(tables.get(table) ?? []), stored]);

      return pickColumns(stored, returning);
    },
    callRpc: async (name, args) => {
      calls.push({ operation: 'rpc', table: name, payload: { ...args } });
      await runOperation('rpc');

      return rpcHandlers.get(name)?.(args) ?? null;
    },
  };

  return {
    gateway,
    tables,
    calls,
    setRows: (table: CloudTable, rows: CloudRow[]) => {
      tables.set(table, rows);
    },
    /** rpc 응답을 정한다 */
    setRpcHandler: (name: CloudRpc, handler: RpcHandler) => {
      rpcHandlers.set(name, handler);
    },
    /** insert 때 채울 서버 기본값 (id·시각 등) */
    setInsertDefaults: (table: CloudTable, defaults: InsertDefaults) => {
      insertDefaults.set(table, defaults);
    },
    /** 다음 해당 작업을 kind 오류로 실패시킨다 */
    failNext: (operation: string, kind: CloudErrorKind) => {
      failures.push({ operation, error: new CloudRequestError(kind) });
    },
    /** 다음 해당 작업을 release를 부를 때까지 붙잡아 둔다 */
    holdNext: (operation: string) => {
      let release: () => void = () => undefined;
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });

      holds.push({ operation, promise });

      return { release: () => release() };
    },
    operationsOf: (table: CloudTable | CloudRpc): string[] =>
      calls.filter((call) => call.table === table).map((call) => call.operation),
  };
};

export const createMountainFixture = (id: string, name: string = id): Mountain => ({
  id,
  name,
  elevation: 1000,
  region: '서울',
  summit: { lng: 127, lat: 37.5 },
});

export const at = (day: number): string => new Date(Date.UTC(2026, 0, day)).toISOString();

export const createPlanFixture = (id: string, updatedAt: string = at(1)): RoutePlan => ({
  id,
  name: `계획 ${id}`,
  mountain: createMountainFixture('bukhan'),
  waypoints: [],
  path: [],
  departure: '2026-01-01T00:00:00.000Z',
  memo: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt,
});

/** 비동기 작업 뒤의 마이크로태스크를 비운다 */
export const flushPromises = async (): Promise<void> => {
  for (let index = 0; index < 10; index += 1) {
    await Promise.resolve();
  }
};
