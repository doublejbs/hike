import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import type { FieldReport, FieldReportDraft } from '@shared/report/FieldReport';
import type { FieldReportBounds } from '@shared/report/FieldReportBounds';
import {
  FIELD_REPORT_COLUMNS,
  decodeFieldReportRow,
  decodeFieldReportRows,
  encodeFieldReportInsert,
} from '@shared/report/FieldReportCodec';
import type { CloudGateway } from './CloudGateway';
import { CloudRequestError } from './CloudRequestError';
import { CloudRpc } from './CloudRpc';
import { CloudTable } from './CloudTable';

/**
 * 현장 제보 저장소 (F22, field_reports — 0004_FieldReports.sql).
 * - 조회는 rpc(ridgeline_list_field_reports)로만 한다 — 로그인하지 않아도(anon) 부를 수 있고, 작성자 식별 열은 오지 않는다.
 * - 쓰기는 로그인한 계정만: insert 본문에 user_id·작성 시각·만료 시각을 넣지 않는다(서버 기본값·트리거).
 * - 실패는 게이트웨이가 분류한 CloudRequestError로 reject 한다 (한도 초과 = LIMIT_EXCEEDED).
 */
export class FieldReportRepository {
  private readonly gateway: CloudGateway;

  constructor(gateway: CloudGateway) {
    this.gateway = gateway;
  }

  /** 경계 상자 안의 제보 (최신순, 깨진 행은 버린다) */
  listInBounds = async (bounds: FieldReportBounds): Promise<FieldReport[]> => {
    const data = await this.gateway.callRpc(CloudRpc.LIST_FIELD_REPORTS, {
      min_lat: bounds.minLat,
      min_lng: bounds.minLng,
      max_lat: bounds.maxLat,
      max_lng: bounds.maxLng,
    });

    return decodeFieldReportRows(data);
  };

  /** 제보를 쓰고 서버가 정한 id·시각이 담긴 제보를 돌려준다 (내 제보) */
  createReport = async (draft: FieldReportDraft): Promise<FieldReport> => {
    const row = await this.gateway.insertRow(
      CloudTable.FIELD_REPORTS,
      encodeFieldReportInsert(draft),
      FIELD_REPORT_COLUMNS,
    );
    const report = decodeFieldReportRow(row === null ? null : { ...row, is_mine: true });

    if (!report) {
      throw new CloudRequestError(CloudErrorKind.UNKNOWN);
    }

    return report;
  };

  /** 내 제보를 지운다 (남의 제보·없는 제보는 RLS가 걸러 아무 일도 없다) */
  deleteReport = async (id: string): Promise<void> => {
    await this.gateway.deleteRows(CloudTable.FIELD_REPORTS, 'id', [id]);
  };
}
