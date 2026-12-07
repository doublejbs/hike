import type { RoutePlan } from '@shared/model/RoutePlan';
import { formatDistance, formatElevation } from '@renderer/util/Format';
import { computePlanStats } from './MobileRouteStats';

/** 계획 목록 행에 보여 줄 문구 */
export interface PlanListSummary {
  title: string;
  mountainName: string;
  /** "8.40 km · ↑ 620 m". 경로가 없거나 잘못되면 "경로 없음" */
  statsText: string;
  /** "12월 7일 수정", 올해가 아니면 "2025년 12월 7일 수정" (기기 시간대). 수정일을 해석할 수 없으면 빈 문자열 */
  updatedText: string;
}

const NO_PATH_TEXT = '경로 없음';
const STATS_SEPARATOR = ' · ';
const ASCENT_MARK = '↑';

/** 거리·오르막 문구 */
const summarizeStats = (plan: RoutePlan): string => {
  const stats = computePlanStats(plan.path);

  if (stats === null) {
    return NO_PATH_TEXT;
  }

  return [formatDistance(stats.distance), `${ASCENT_MARK} ${formatElevation(stats.ascent)}`].join(
    STATS_SEPARATOR,
  );
};

/** 수정일 문구. now와 같은 해(기기 시간대)면 연도를 생략한다 */
const summarizeUpdatedAt = (updatedAt: string, now: Date): string => {
  const time = Date.parse(updatedAt);

  if (Number.isNaN(time)) {
    return '';
  }

  const date = new Date(time);
  const monthDay = `${date.getMonth() + 1}월 ${date.getDate()}일`;

  if (date.getFullYear() === now.getFullYear()) {
    return `${monthDay} 수정`;
  }

  return `${date.getFullYear()}년 ${monthDay} 수정`;
};

/** 모바일 계획 목록 한 행의 문구를 만든다 (now: 연도 생략 기준 — 테스트에서 주입) */
export const summarizePlanForList = (plan: RoutePlan, now: Date = new Date()): PlanListSummary => ({
  title: plan.name,
  mountainName: plan.mountain.name,
  statsText: summarizeStats(plan),
  updatedText: summarizeUpdatedAt(plan.updatedAt, now),
});
