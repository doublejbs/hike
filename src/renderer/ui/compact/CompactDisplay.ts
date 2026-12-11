import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import type { RouteStats } from '@shared/model/RouteStats';
import { buildProfile } from '@shared/domain/route/ProfileBuilder';
import { computeRouteStats } from '@shared/domain/route/RouteStats';
import { CourseSheetMode } from '@renderer/model/CourseSheetMode';
import { FlythroughMode } from '@renderer/model/FlythroughMode';

/** 좁은 화면 가상 등산 시점: 조감 (1인칭은 폰 화면에서 너무 가깝다) */
export const COMPACT_FLYTHROUGH_MODE = FlythroughMode.ORBIT;

/** 인기 코스 출발 시각(현지 시) — 가상 등산 장면이 밝은 낮이 되게 */
export const COURSE_DEPARTURE_HOUR = 10;

/** 인기 코스 출발 일시: 오늘 COURSE_DEPARTURE_HOUR시 (ISO 8601) */
export const buildCourseDeparture = (now: Date): string => {
  const departure = new Date(now);

  departure.setHours(COURSE_DEPARTURE_HOUR, 0, 0, 0);

  return departure.toISOString();
};

/** 인기 코스 목록 위 안내 (비로그인 + 베타 홍보 중) */
export const COURSES_BETA_NOTE = '베타 기간에는 로그인만 하면 가상 등산이 무료입니다.';
/** "가상 등산 보기" 아래 보조 문구 (비로그인 + 베타 홍보 중) */
export const FLY_BUTTON_SIGNED_OUT_NOTE = '로그인하면 바로 재생됩니다 · 베타 기간 무료';
/** 위쪽 줄 아래 배너 안내 */
export const WIDE_SCREEN_HINT = '경로를 직접 그리고 날씨·시간표를 보려면 PC에서 열어 주세요.';

interface SheetInput {
  isFlying: boolean;
  hasRoute: boolean;
}

/** 아래 시트 상태: 가상 등산 중이면 숨김, 경로가 있으면 요약, 없으면 인기 코스 목록 (순수 함수 — 테스트 대상) */
export const resolveCourseSheetMode = ({ isFlying, hasRoute }: SheetInput): CourseSheetMode => {
  if (isFlying) {
    return CourseSheetMode.HIDDEN;
  }

  return hasRoute ? CourseSheetMode.DETAIL : CourseSheetMode.COURSES;
};

/** 비로그인이고 베타 홍보 중일 때만 문구, 아니면 null */
export const describeSignedOutBetaNote = (isSignedOut: boolean, isBetaPromoted: boolean, note: string): string | null =>
  isSignedOut && isBetaPromoted ? note : null;

/** 코스 카드 지표: 저장된 경로(고도 포함)로 거리·누적 상승·예상 시간을 계산한다 */
export const computeCourseStats = (course: FeaturedCourse): RouteStats =>
  computeRouteStats(
    buildProfile(
      course.plan.path,
      course.plan.path.map((point) => point.elevation),
    ),
  );
