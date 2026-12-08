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
}
