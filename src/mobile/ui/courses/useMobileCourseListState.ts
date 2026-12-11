import { useEffect, useState } from 'react';
import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { loadFeaturedCourses } from '@renderer/data/FeaturedCourseCatalog';

/** 인기 코스 목록 (앱 비로그인 화면): 처음 그릴 때 한 번 불러온다. 실패하면 hasError */
export const useMobileCourseListState = () => {
  const [courses, setCourses] = useState<FeaturedCourse[] | null>(null);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let isMounted = true;

    loadFeaturedCourses()
      .then((loaded) => {
        if (isMounted) {
          setCourses(loaded);
        }
      })
      .catch(() => {
        if (isMounted) {
          setHasError(true);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  return { courses, hasError };
};
