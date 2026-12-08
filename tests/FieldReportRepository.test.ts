import { describe, expect, it } from 'vitest';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { FieldReportKind } from '@shared/report/FieldReportKind';
import { CloudRequestError, getCloudErrorKind, toCloudRequestError } from '@renderer/cloud/CloudRequestError';
import { CloudRpc } from '@renderer/cloud/CloudRpc';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { FieldReportRepository } from '@renderer/cloud/FieldReportRepository';
import { createFakeGateway } from './CloudFakes';

const ROW = {
  id: 'r-1',
  kind: 'HAZARD',
  lat: 37.66,
  lng: 126.98,
  elevation_m: 500,
  note: '결빙 구간',
  created_at: '2026-12-08T01:00:00Z',
  expires_at: '2027-01-07T01:00:00Z',
  is_mine: true,
};

const DRAFT = {
  kind: FieldReportKind.FACILITY,
  point: { lat: 37.5, lng: 127.1 },
  elevation: null,
  note: '로프 끊어짐',
};

describe('FieldReportRepository (현장 제보 저장소)', () => {
  it('조회는 rpc(ridgeline_list_field_reports)에 경계 상자를 snake_case 인자로 넘기고, 깨진 행은 버린다', async () => {
    const fake = createFakeGateway();

    fake.setRpcHandler(CloudRpc.LIST_FIELD_REPORTS, () => [ROW, { ...ROW, id: 'r-2', kind: 'UNKNOWN' }]);

    const reports = await new FieldReportRepository(fake.gateway).listInBounds({
      minLat: 37.6,
      minLng: 126.9,
      maxLat: 37.75,
      maxLng: 127.05,
    });

    expect(CloudRpc.LIST_FIELD_REPORTS).toBe('ridgeline_list_field_reports');
    expect(fake.calls).toEqual([
      {
        operation: 'rpc',
        table: CloudRpc.LIST_FIELD_REPORTS,
        payload: { min_lat: 37.6, min_lng: 126.9, max_lat: 37.75, max_lng: 127.05 },
      },
    ]);
    expect(reports.map((report) => [report.id, report.isMine])).toEqual([['r-1', true]]);
  });

  it('insert 본문은 종류·좌표·고도·메모만 (user_id·작성·만료 시각 없음), 돌려받은 행은 내 제보', async () => {
    const fake = createFakeGateway();

    fake.setInsertDefaults(CloudTable.FIELD_REPORTS, () => ({
      id: 'new-1',
      user_id: 'user-a',
      created_at: '2026-12-08T02:00:00Z',
      expires_at: '2027-01-07T02:00:00Z',
    }));

    const report = await new FieldReportRepository(fake.gateway).createReport(DRAFT);
    const [call] = fake.calls;

    expect(CloudTable.FIELD_REPORTS).toBe('field_reports');
    expect(call?.operation).toBe('insert');
    expect(call?.table).toBe(CloudTable.FIELD_REPORTS);
    expect(call?.payload.row).toEqual({ kind: 'FACILITY', lat: 37.5, lng: 127.1, elevation_m: null, note: '로프 끊어짐' });
    expect(call?.payload.returning).not.toContain('user_id');
    expect(report).toMatchObject({ id: 'new-1', kind: FieldReportKind.FACILITY, isMine: true, elevation: null });
    expect(report.createdAtMs).toBe(Date.parse('2026-12-08T02:00:00Z'));
  });

  it('insert 응답이 비거나 깨지면 UNKNOWN으로 reject', async () => {
    const fake = createFakeGateway();

    await expect(new FieldReportRepository(fake.gateway).createReport(DRAFT)).rejects.toBeInstanceOf(CloudRequestError);
  });

  it('삭제는 id 열로 지운다', async () => {
    const fake = createFakeGateway();

    await new FieldReportRepository(fake.gateway).deleteReport('r-1');

    expect(fake.calls).toEqual([
      { operation: 'delete', table: CloudTable.FIELD_REPORTS, payload: { column: 'id', values: ['r-1'] } },
    ]);
  });

  it('게이트웨이 오류는 분류된 그대로 reject (한도 초과 = LIMIT_EXCEEDED)', async () => {
    const fake = createFakeGateway();

    fake.failNext('insert', CloudErrorKind.LIMIT_EXCEEDED);

    const error = await new FieldReportRepository(fake.gateway).createReport(DRAFT).catch((reason: unknown) => reason);

    expect(getCloudErrorKind(error)).toBe(CloudErrorKind.LIMIT_EXCEEDED);
  });

  it('서버 한도 트리거의 원본 오류(P0001·RIDGELINE_LIMIT_EXCEEDED·field_reports)는 LIMIT_EXCEEDED로 분류된다', () => {
    const error = toCloudRequestError(
      { code: 'P0001', message: 'RIDGELINE_LIMIT_EXCEEDED', details: 'field_reports' },
      400,
    );

    expect(error.kind).toBe(CloudErrorKind.LIMIT_EXCEEDED);
  });
});
