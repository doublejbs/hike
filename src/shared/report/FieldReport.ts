import type { GeoPoint } from '../model/GeoPoint';
import type { FieldReportKind } from './FieldReportKind';

/** 지도에 보이는 현장 제보 한 건 (작성자 식별 정보는 없다 — 내 제보인지만) */
export interface FieldReport {
  id: string;
  kind: FieldReportKind;
  point: GeoPoint;
  /** 제보 지점의 DEM 고도 (m). 모르면 null */
  elevation: number | null;
  note: string;
  /** 작성 시각 (서버 시각, ms) */
  createdAtMs: number;
  /** 만료 시각 (ms) — 이 시각이 지나면 서버 조회에서 빠진다 */
  expiresAtMs: number;
  /** 로그인한 내가 쓴 제보인지 (비로그인이면 늘 false) */
  isMine: boolean;
}

/** 검증을 통과한 제보 입력 (서버로 보내는 값 — 작성자·시각은 서버가 정한다) */
export interface FieldReportDraft {
  kind: FieldReportKind;
  point: GeoPoint;
  elevation: number | null;
  /** 정규화한 메모 (줄바꿈 통일·앞뒤 공백 제거) */
  note: string;
}
