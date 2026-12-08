import { FieldReportKind } from './FieldReportKind';

/** 제보 종류별 표시 정보 */
export interface FieldReportKindMeta {
  /** 한글 이름 */
  label: string;
  /** 짧은 설명 (작성 창의 종류 버튼 보조 문구) */
  hint: string;
  /** 지도 마커·칩 색 */
  color: string;
  /** 마커 안에 그리는 아이콘 글자 (한 글자) */
  glyph: string;
}

/** 종류별 한글 라벨·아이콘 색·글자 (지도·작성 창·인스펙터·모바일 시트 공용) */
export const FIELD_REPORT_KIND_META: Record<FieldReportKind, FieldReportKindMeta> = {
  [FieldReportKind.CLOSURE]: { label: '통제', hint: '출입 금지', color: '#CD4246', glyph: '통' },
  [FieldReportKind.HAZARD]: { label: '위험', hint: '낙석·결빙·붕괴·급류', color: '#EC9A3C', glyph: '위' },
  [FieldReportKind.TRAIL_DAMAGE]: { label: '길 훼손', hint: '유실·끊김', color: '#C6A07A', glyph: '길' },
  [FieldReportKind.FACILITY]: { label: '시설 고장', hint: '데크·로프·이정표·화장실', color: '#4C90F0', glyph: '시' },
  [FieldReportKind.WILDLIFE]: { label: '야생동물', hint: '멧돼지·뱀·벌 등', color: '#32A467', glyph: '동' },
  [FieldReportKind.OTHER]: { label: '기타', hint: '그 밖의 현장 상황', color: '#ABB3BF', glyph: '기' },
};

/** 작성 창에 보이는 순서 */
export const FIELD_REPORT_KINDS: readonly FieldReportKind[] = [
  FieldReportKind.CLOSURE,
  FieldReportKind.HAZARD,
  FieldReportKind.TRAIL_DAMAGE,
  FieldReportKind.FACILITY,
  FieldReportKind.WILDLIFE,
  FieldReportKind.OTHER,
];

const KIND_VALUES = new Set<string>(Object.values(FieldReportKind));

/** 알려진 제보 종류인지 (서버 행·입력 검증) */
export const isFieldReportKind = (value: unknown): value is FieldReportKind =>
  typeof value === 'string' && KIND_VALUES.has(value);
