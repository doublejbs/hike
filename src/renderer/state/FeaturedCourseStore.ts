import { create } from 'zustand';
import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { LoadState } from '@renderer/model/LoadState';

/** 좁은 화면 인기 코스 (F33) */
interface FeaturedCourseState {
  courses: FeaturedCourse[];
  loadState: LoadState;
  /** 지금 지도에 연 인기 코스 id. 다른 계획(공유 링크 등)을 열면 null */
  openedCourseId: string | null;
  beginLoading: () => void;
  setLoaded: (courses: FeaturedCourse[]) => void;
  setLoadFailed: () => void;
  setOpenedCourseId: (id: string | null) => void;
}

export const useFeaturedCourseStore = create<FeaturedCourseState>((set) => ({
  courses: [],
  loadState: LoadState.IDLE,
  openedCourseId: null,
  beginLoading: () => set({ loadState: LoadState.LOADING }),
  setLoaded: (courses) => set({ courses, loadState: LoadState.READY }),
  setLoadFailed: () => set({ loadState: LoadState.ERROR }),
  setOpenedCourseId: (openedCourseId) => set({ openedCourseId }),
}));

/** 지금 연 인기 코스 (없으면 null) */
export const selectOpenedCourse = (state: FeaturedCourseState): FeaturedCourse | null =>
  state.courses.find((course) => course.id === state.openedCourseId) ?? null;
