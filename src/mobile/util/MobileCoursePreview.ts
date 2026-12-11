import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import type { ProfileSample } from '@shared/model/ProfileSample';
import { buildProfile } from '@shared/domain/route/ProfileBuilder';
import { computeCumulativeTimes } from '@renderer/util/ProfileMath';
import { formatDistance, formatDuration } from '@renderer/util/Format';
import { computeCourseStats } from '@renderer/ui/compact/CompactDisplay';

/** 가상 등산 진행 막대의 단계 수 (0–1000) */
export const FLYTHROUGH_SLIDER_STEPS = 1000;

/** 앱 코스 미리 보기의 비로그인 안내 */
export const COURSE_LIST_TITLE = '인기 코스 미리 보기';
export const COURSE_LIST_NOTE = '로그인 없이 인기 코스를 가상 등산으로 둘러볼 수 있습니다.';
export const COURSE_LIST_ERROR = '인기 코스를 불러오지 못했습니다.';

/** 가상 등산 컨트롤러가 읽는 경로 프로파일·누적 시간 (저장된 경로 고도로 만든다 — 순수 함수) */
export const buildCourseFlythroughRoute = (course: FeaturedCourse): { profile: ProfileSample[]; times: number[] } => {
  const profile = buildProfile(
    course.plan.path,
    course.plan.path.map((point) => point.elevation),
  );

  return { profile, times: computeCumulativeTimes(profile) };
};

/** 코스 목록 한 줄 지표: "거리 · +누적 상승 m · 예상 시간" (순수 함수) */
export const describeCourseStats = (course: FeaturedCourse): string => {
  const stats = computeCourseStats(course);

  return [
    formatDistance(stats.distance),
    `+${Math.round(stats.ascent).toLocaleString('en-US')} m`,
    formatDuration(stats.durationSeconds),
  ].join(' · ');
};

/** 진행 막대 값(0–1000) ↔ 거리(m) (순수 함수) */
export const toSliderValue = (distance: number, total: number): number =>
  total > 0 ? Math.round((Math.min(total, Math.max(0, distance)) / total) * FLYTHROUGH_SLIDER_STEPS) : 0;

export const fromSliderValue = (value: number, total: number): number =>
  (Math.min(FLYTHROUGH_SLIDER_STEPS, Math.max(0, value)) / FLYTHROUGH_SLIDER_STEPS) * total;
