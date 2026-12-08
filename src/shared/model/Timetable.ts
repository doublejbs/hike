/** 산행 시간표의 경유점 한 줄 (F27) */
export interface TimetableRow {
  /** 경유점 순서 (0부터) */
  index: number;
  /** 도착 시각 ISO 8601 (분 단위 반올림). 출발점은 null */
  arrival: string | null;
  /** 머무는 분. 출발점·도착점은 0 */
  stayMinutes: number;
  /** 출발 시각 ISO 8601 (분 단위 반올림). 도착점은 null */
  departure: string | null;
  /** 출발점부터 누적 거리 (m) */
  cumulativeDistance: number;
  /** 출발부터 이 경유점 도착까지 경과 (초, 반올림 전). 출발점은 0 */
  elapsedSeconds: number;
  /** 출발부터 이 경유점 출발까지 경과 (초, 반올림 전). 도착점은 null */
  departureElapsedSeconds: number | null;
}

/** 산행 시간표 합계 (초, 반올림 전) */
export interface TimetableTotals {
  movingSeconds: number;
  restSeconds: number;
  staySeconds: number;
  totalSeconds: number;
}

/** 산행 시간표 계산 결과. 계산할 수 없으면 rows가 비어 있다 */
export interface Timetable {
  rows: TimetableRow[];
  totals: TimetableTotals;
}
