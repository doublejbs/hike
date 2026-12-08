import type { SupabaseClient } from '@supabase/supabase-js';
import { isRecord } from '@shared/util/TypeGuard';
import type { CloudGateway, CloudRow } from './CloudGateway';
import { toCloudRequestError } from './CloudRequestError';

interface QueryResult {
  data?: unknown;
  error: unknown;
  status: number;
}

/** PostgREST 응답의 error를 분류된 CloudRequestError로 바꾼다. fetch 예외도 같은 규칙으로 분류한다 */
const runQuery = async (query: PromiseLike<QueryResult>): Promise<unknown> => {
  let result: QueryResult;

  try {
    result = await query;
  } catch (error) {
    throw toCloudRequestError(error);
  }

  if (result.error) {
    throw toCloudRequestError(result.error, result.status);
  }

  return result.data;
};

/** supabase-js(PostgREST) CloudGateway. user_id는 보내지 않는다(RLS·서버 기본값) */
export const createSupabaseGateway = (client: SupabaseClient): CloudGateway => ({
  selectRows: async (table, columns, order) => {
    const select = client.from(table).select(columns.join(','));
    const data = await runQuery(order ? select.order(order.column, { ascending: order.ascending }) : select);

    return Array.isArray(data) ? data.filter((row): row is CloudRow => isRecord(row)) : [];
  },
  upsertRows: async (table, rows, conflictColumns) => {
    await runQuery(client.from(table).upsert(rows, { onConflict: conflictColumns.join(',') }));
  },
  deleteRows: async (table, column, values) => {
    await runQuery(
      client
        .from(table)
        .delete()
        .in(column, [...values]),
    );
  },
  insertRow: async (table, row, returning) => {
    const data = await runQuery(client.from(table).insert(row).select(returning.join(',')));
    const first: unknown = Array.isArray(data) ? data[0] : data;

    return isRecord(first) ? first : null;
  },
  callRpc: async (name, args) => runQuery(client.rpc(name, args)),
});
