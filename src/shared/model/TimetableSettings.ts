import type { HikingPace } from './HikingPace';
import type { PackWeight } from './PackWeight';

/** 산행 시간표 설정 (F27 — 계획에 선택 필드로 함께 저장) */
export interface TimetableSettings {
  pace: HikingPace;
  pack: PackWeight;
  /** 걷기 60분마다 쉬는 분 (0–30 정수) */
  restMinutesPerHour: number;
  /** 경유점별 머무는 분 (경유점 순서와 같은 길이, 0–600 정수). 출발점·도착점 값은 쓰지 않는다 */
  stayMinutes: number[];
  /**
   * 경유점별 숙박 (F30 — 경유점 순서와 같은 길이). null은 숙박 아님, 문자열은 다음 날 출발 시각 "HH:mm"(24시간).
   * 출발점·도착점 값은 늘 null로 본다. 옛 계획에는 없다(정규화하면 모두 null)
   */
  overnights?: (string | null)[];
}
