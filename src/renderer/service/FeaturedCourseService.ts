import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { trackEvent } from '@renderer/analytics/AnalyticsService';
import { loadFeaturedCourses } from '@renderer/data/FeaturedCourseCatalog';
import { LoadState } from '@renderer/model/LoadState';
import { useFeaturedCourseStore } from '@renderer/state/FeaturedCourseStore';
import { loadFeaturedCourse } from './PlanService';
import { clearRoute } from './RouteService';

/** 인기 코스를 한 번 읽는다 (읽는 중·읽음이면 다시 읽지 않는다, 실패하면 다음 호출에서 다시) */
export const ensureFeaturedCourses = async (): Promise<void> => {
  const store = useFeaturedCourseStore.getState();

  if (store.loadState === LoadState.LOADING || store.loadState === LoadState.READY) {
    return;
  }

  store.beginLoading();

  try {
    useFeaturedCourseStore.getState().setLoaded(await loadFeaturedCourses());
  } catch {
    useFeaturedCourseStore.getState().setLoadFailed();
  }
};

export const openFeaturedCourse = async (course: FeaturedCourse): Promise<void> => {
  trackEvent(AnalyticsEvent.COURSE_OPEN, { courseId: course.id });
  await loadFeaturedCourse(course);
};

/** 연 코스를 닫고 목록으로 돌아간다 (지도 위 경로를 비운다) */
export const closeFeaturedCourse = (): void => {
  useFeaturedCourseStore.getState().setOpenedCourseId(null);
  clearRoute();
};
