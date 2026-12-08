import type { TimetableTotals } from '@shared/model/Timetable';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import type { LatestDeparture } from '@shared/domain/route/TimetableDaylight';
import { SUNSET_BUFFER_MINUTES } from '@shared/domain/route/TimetableDaylight';
import { LatestDepartureDisplayMode } from '@renderer/model/LatestDepartureDisplayMode';
import { formatDuration } from './Format';

/** "늦어도 출발" 옆에 붙는 기준 문구 (F27-D) */
export const LATEST_DEPARTURE_BASIS_TEXT = `일몰 ${SUNSET_BUFFER_MINUTES}분 전 도착 기준`;

/** 해가 떠 있는 동안 마칠 수 없을 때의 경고 본문 (F27-D) */
export const LATEST_DEPARTURE_IMPOSSIBLE_DETAIL = `일몰 ${SUNSET_BUFFER_MINUTES}분 전까지 마치려면 일출 전에 출발해야 합니다. 경로를 나누거나 머무는 시간을 줄여 보세요.`;

/** 시간표 행 라벨: 처음은 "출발", 끝은 "도착", 사이는 "경유" (번호는 배지에 이미 있다) */
export const labelTimetableRow = (index: number, lastIndex: number): string => {
  if (index === 0) {
    return '출발';
  }

  if (index === lastIndex) {
    return '도착';
  }

  return '경유';
};

/** 요약 아래 한 줄: "휴식 1h 20m · 머묾 30m" (KPI 셀에 넣으면 잘리므로 따로 보인다) */
export const formatPauseBreakdown = (totals: TimetableTotals): string =>
  `휴식 ${formatDuration(totals.restSeconds)} · 머묾 ${formatDuration(totals.staySeconds)}`;

/** 일몰 역산 결과 → "늦어도 출발" 표시 방식 */
export const resolveLatestDepartureMode = (latest: LatestDeparture | null): LatestDepartureDisplayMode => {
  if (!latest) {
    return LatestDepartureDisplayMode.HIDDEN;
  }

  return latest.canFinishInDaylight ? LatestDepartureDisplayMode.AVAILABLE : LatestDepartureDisplayMode.IMPOSSIBLE;
};

/**
 * 분 입력 draft 문자열을 커밋할 값으로 바꾼다 (blur·Enter 때).
 * 빈 값은 최솟값, 숫자가 아니면("-" 등) 이전 값(fallback), 소수는 반올림, 범위 밖은 잘라 쓴다
 */
export const parseMinutesDraft = (raw: string, fallback: number, min: number, max: number): number => {
  const trimmed = raw.trim();

  if (trimmed === '') {
    return min;
  }

  const value = Number(trimmed);

  if (!Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, Math.round(value)));
};

/** 입력 중 값(draft)을 시작할 때의 기준. 하나라도 참조가 달라지면 그 draft는 다른 경유점·계획의 값이므로 버린다 */
export interface TimetableDraftBase {
  settings: TimetableSettings;
  waypoints: readonly unknown[];
  isAvailable: boolean;
}

/** 휴식·머묾 입력 중 값 (기준과 함께 든다) */
export interface TimetableDraft {
  base: TimetableDraftBase;
  /** 휴식 입력 중 문자열 (입력 중이 아니면 null) */
  rest: string | null;
  /** 경유점 인덱스 → 머묾 입력 중 문자열 */
  stays: Record<number, string>;
}

/** 두 기준이 같은지 (참조 비교) */
export const isSameDraftBase = (left: TimetableDraftBase, right: TimetableDraftBase): boolean =>
  left.settings === right.settings && left.waypoints === right.waypoints && left.isAvailable === right.isAvailable;

/** 들고 있는 draft가 현재 기준과 같으면 그대로, 다르면(계획 불러오기·경유점 변경·잠금 전환 등) 빈 draft */
export const resolveTimetableDraft = (draft: TimetableDraft | null, base: TimetableDraftBase): TimetableDraft => {
  if (draft && isSameDraftBase(draft.base, base)) {
    return draft;
  }

  return { base, rest: null, stays: {} };
};
