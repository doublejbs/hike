import { useEffect, useMemo } from 'react';
import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { IS_BETA_PROMOTED } from '@shared/billing/BetaPromotion';
import { rateDifficulty } from '@shared/domain/route/DifficultyRater';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { closeFeaturedCourse, ensureFeaturedCourses, openFeaturedCourse } from '@renderer/service/FeaturedCourseService';
import { startFlythrough } from '@renderer/service/FlythroughLauncher';
import { useAccountStore } from '@renderer/state/AccountStore';
import { selectOpenedCourse, useFeaturedCourseStore } from '@renderer/state/FeaturedCourseStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import {
  COMPACT_FLYTHROUGH_MODE,
  COURSES_BETA_NOTE,
  describeSignedOutBetaNote,
  FLY_BUTTON_SIGNED_OUT_NOTE,
  resolveCourseSheetMode,
} from './CompactDisplay';

/** 좁은 화면 아래 시트 (F33): 인기 코스 목록 ↔ 연 코스 요약·가상 등산 */
export const useCourseSheetState = () => {
  const courses = useFeaturedCourseStore((state) => state.courses);
  const loadState = useFeaturedCourseStore((state) => state.loadState);
  const openedCourse = useFeaturedCourseStore(selectOpenedCourse);
  const isFlying = useFlythroughStore((state) => state.isActive);
  const hasRoute = useRouteStore((state) => state.profile.length >= 2);
  const planName = useRouteStore((state) => state.name);
  const stats = useRouteStore((state) => state.stats);
  const maxSacScale = useRouteStore((state) => state.maxSacScale);
  const isSignedOut = useAccountStore((state) => state.status === AccountStatus.SIGNED_OUT);
  const mode = resolveCourseSheetMode({ isFlying, hasRoute });

  const difficulty = useMemo(
    () => (stats && stats.distance > 0 ? rateDifficulty({ distance: stats.distance, ascent: stats.ascent, maxSacScale }) : null),
    [stats, maxSacScale],
  );

  useEffect(() => {
    void ensureFeaturedCourses();
  }, []);

  const handleOpenCourse = (course: FeaturedCourse) => {
    void openFeaturedCourse(course);
  };

  // 좁은 화면은 시점 전환이 없으므로 경로와 지형이 함께 보이는 조감 시점으로 연다
  const handleFly = () => {
    useFlythroughStore.getState().setMode(COMPACT_FLYTHROUGH_MODE);
    startFlythrough();
  };

  const handleBack = () => {
    closeFeaturedCourse();
  };

  return {
    mode,
    courses,
    loadState,
    title: openedCourse?.title ?? (planName.trim() || '이름 없는 계획'),
    summary: openedCourse?.summary ?? null,
    stats,
    difficulty,
    coursesNote: describeSignedOutBetaNote(isSignedOut, IS_BETA_PROMOTED, COURSES_BETA_NOTE),
    flyNote: describeSignedOutBetaNote(isSignedOut, IS_BETA_PROMOTED, FLY_BUTTON_SIGNED_OUT_NOTE),
    handleOpenCourse,
    handleFly,
    handleBack,
  };
};
