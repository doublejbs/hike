import { isRecord } from '../util/TypeGuard';
import type { FieldReport, FieldReportDraft } from './FieldReport';
import { isFieldReportKind } from './FieldReportKindMeta';
import { isValidReportPoint, normalizeReportElevation } from './FieldReportRules';

/** 조회 함수·insert 응답에서 읽는 열 (작성자 식별 열은 없다) */
export const FIELD_REPORT_COLUMNS = ['id', 'kind', 'lat', 'lng', 'elevation_m', 'note', 'created_at', 'expires_at'] as const;

const parseTime = (value: unknown): number | null => {
  if (typeof value !== 'string') {
    return null;
  }

  const time = Date.parse(value);

  return Number.isFinite(time) ? time : null;
};

/** 서버 행 하나를 해석한다. 형식이 깨졌거나 모르는 kind면 null (버린다) */
export const decodeFieldReportRow = (row: unknown): FieldReport | null => {
  if (!isRecord(row)) {
    return null;
  }

  const { id, kind, lat, lng, note } = row;
  const point = { lat: Number(lat), lng: Number(lng) };
  const createdAtMs = parseTime(row.created_at);
  const expiresAtMs = parseTime(row.expires_at);

  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    !isFieldReportKind(kind) ||
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !isValidReportPoint(point) ||
    typeof note !== 'string' ||
    note.trim().length === 0 ||
    createdAtMs === null ||
    expiresAtMs === null
  ) {
    return null;
  }

  return {
    id,
    kind,
    point,
    elevation: normalizeReportElevation(typeof row.elevation_m === 'number' ? row.elevation_m : null),
    note,
    createdAtMs,
    expiresAtMs,
    isMine: row.is_mine === true,
  };
};

/** 서버 행 목록을 해석한다 (깨진 행은 버리고, 같은 id는 처음 것만 남긴다) */
export const decodeFieldReportRows = (rows: unknown): FieldReport[] => {
  if (!Array.isArray(rows)) {
    return [];
  }

  const seen = new Set<string>();
  const reports: FieldReport[] = [];

  for (const row of rows) {
    const report = decodeFieldReportRow(row);

    if (report && !seen.has(report.id)) {
      seen.add(report.id);
      reports.push(report);
    }
  }

  return reports;
};

/** insert 본문: user_id·작성 시각·만료 시각은 보내지 않는다 (서버 기본값·트리거가 정한다) */
export const encodeFieldReportInsert = (draft: FieldReportDraft): Record<string, unknown> => ({
  kind: draft.kind,
  lat: draft.point.lat,
  lng: draft.point.lng,
  elevation_m: draft.elevation,
  note: draft.note,
});
