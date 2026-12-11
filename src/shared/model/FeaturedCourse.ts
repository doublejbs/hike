import type { RoutePlan } from './RoutePlan';

/** 좁은 화면 첫 화면의 인기 코스 (F33) */
export interface FeaturedCourse {
  id: string;
  title: string;
  summary: string;
  plan: RoutePlan;
}
