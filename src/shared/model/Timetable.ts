/** 산행 시간표의 경유점 한 줄 (F27) */
export interface TimetableRow {
  /** 경유점 순서 (0부터) */
  index: number;
  /** 도착 시각 ISO 8601 (분 단위 반올림). 출발점은 null */
  arrival: string | null;
  /** 머무는 분. 출발점·도착점·숙박 지점은 0 */
  stayMinutes: number;
  /** 출발 시각 ISO 8601 (분 단위 반올림, 숙박 지점은 다음 날 출발 시각). 도착점은 null */
  departure: string | null;
  /** 출발점부터 누적 거리 (m) */
  cumulativeDistance: number;
  /** 출발부터 이 경유점 도착까지 벽시계 경과 (초, 반올림 전 — 숙박 대기 포함). 출발점은 0 */
  elapsedSeconds: number;
  /** 출발부터 이 경유점 출발까지 벽시계 경과 (초, 반올림 전 — 숙박 대기 포함). 도착점은 null */
  departureElapsedSeconds: number | null;
  /** 이 경유점에 도착하는 일차 (1부터, 출발점은 1) (F30) */
  day: number;
  /** 숙박 지점인지 — 여기서 일정이 끊겨 다음 날 출발한다 (F30) */
  isOvernight: boolean;
}

/** 산행 하루치 요약 (F30). 숙박 대기 시간은 들어가지 않는다 */
export interface TimetableDay {
  /** 일차 (1부터) */
  day: number;
  /** 그 날 출발 경유점 순서 */
  startIndex: number;
  /** 그 날 마지막(숙박 또는 도착) 경유점 순서 */
  endIndex: number;
  /** 그 날 출발 시각 ISO 8601 (분 단위 반올림) */
  departure: string;
  /** 그 날 마지막 경유점 도착 시각 ISO 8601 (분 단위 반올림) */
  arrival: string;
  /** 그 날 걷는 거리 (m) */
  distance: number;
  movingSeconds: number;
  restSeconds: number;
  staySeconds: number;
  /** 그 날 출발부터 마지막 경유점 도착까지 (초 — 이동 + 휴식 + 머묾) */
  totalSeconds: number;
}

/** 산행 시간표 합계 (초, 반올림 전) */
export interface TimetableTotals {
  movingSeconds: number;
  restSeconds: number;
  staySeconds: number;
  /** 이동 + 휴식 + 머묾 (숙박 대기 제외) (F30) */
  activeSeconds: number;
  /** 출발부터 최종 도착까지 벽시계 경과 (숙박 대기 포함). 숙박이 없으면 activeSeconds와 같다 (F30) */
  elapsedSeconds: number;
}

/** 산행 시간표 계산 결과. 계산할 수 없으면 rows·days가 비어 있다 */
export interface Timetable {
  rows: TimetableRow[];
  /** 일차별 요약 (F30). 숙박이 없으면 1개 */
  days: TimetableDay[];
  totals: TimetableTotals;
}
