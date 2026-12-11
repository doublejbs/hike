import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { COURSE_LIST_ERROR, COURSE_LIST_NOTE, COURSE_LIST_TITLE, describeCourseStats } from '@mobile/util/MobileCoursePreview';
import { useMobileCourseListState } from './useMobileCourseListState';

interface Props {
  onOpenCourse: (course: FeaturedCourse) => void;
}

/** 비로그인 계획 탭 아래의 인기 코스 목록: 누르면 코스 미리 보기(가상 등산)를 연다 */
export const MobileCourseListView = ({ onOpenCourse }: Props) => {
  const { courses, hasError } = useMobileCourseListState();

  return (
    <section className="m-course-list" aria-labelledby="m-course-list-title">
      <h2 className="m-course-list__title" id="m-course-list-title">
        {COURSE_LIST_TITLE}
      </h2>
      <p className="m-course-list__note">{COURSE_LIST_NOTE}</p>
      {hasError && <p className="m-course-list__note">{COURSE_LIST_ERROR}</p>}
      {courses === null && !hasError && <div className="progress m-course-list__progress" aria-label="인기 코스를 불러오는 중" />}
      {courses !== null && (
        <ul className="m-plan-list">
          {courses.map((course) => (
            <li key={course.id}>
              <button
                type="button"
                className="m-plan-row"
                onClick={() => {
                  onOpenCourse(course);
                }}
              >
                <span className="m-plan-row__title">{course.title}</span>
                <span className="m-plan-row__mountain">{course.plan.mountain.name}</span>
                <span className="m-plan-row__meta num">{describeCourseStats(course)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
