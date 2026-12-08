/** 등산로 현장 제보 종류 (F22). 서버 field_reports.kind check 제약과 같은 값 */
export enum FieldReportKind {
  /** 통제·출입 금지 */
  CLOSURE = 'CLOSURE',
  /** 위험 (낙석·결빙·붕괴·급류 등) */
  HAZARD = 'HAZARD',
  /** 길 훼손·유실 */
  TRAIL_DAMAGE = 'TRAIL_DAMAGE',
  /** 시설 고장 (데크·로프·이정표·화장실 등) */
  FACILITY = 'FACILITY',
  /** 야생동물 출몰 */
  WILDLIFE = 'WILDLIFE',
  /** 기타 */
  OTHER = 'OTHER',
}
