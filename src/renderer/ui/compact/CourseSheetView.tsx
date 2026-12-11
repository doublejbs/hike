import { CourseSheetMode } from '@renderer/model/CourseSheetMode';
import { LoadState } from '@renderer/model/LoadState';
import { CourseCardView } from './CourseCardView';
import { CourseDetailView } from './CourseDetailView';
import { useCourseSheetState } from './useCourseSheetState';

/** 좁은 화면 아래 시트 (F33): 인기 코스 목록 또는 연 코스 요약. 가상 등산 중에는 숨긴다 */
export const CourseSheetView = () => {
  const {
    mode,
    courses,
    loadState,
    title,
    summary,
    stats,
    difficulty,
    coursesNote,
    flyNote,
    handleOpenCourse,
    handleFly,
    handleBack,
  } = useCourseSheetState();

  if (mode === CourseSheetMode.HIDDEN) {
    return null;
  }

  if (mode === CourseSheetMode.DETAIL) {
    return (
      <section className="course-sheet" aria-label="코스 요약">
        <CourseDetailView
          title={title}
          summary={summary}
          stats={stats}
          difficulty={difficulty}
          flyNote={flyNote}
          onFly={handleFly}
          onBack={handleBack}
        />
      </section>
    );
  }

  return (
    <section className="course-sheet" aria-label="인기 코스">
      <div className="course-sheet__header">
        <h2 className="course-sheet__title">인기 코스</h2>
        <span className="course-sheet__sub">골라서 가상 등산으로 미리 걸어 보세요</span>
      </div>
      {coursesNote ? <p className="course-sheet__note">{coursesNote}</p> : null}
      {loadState === LoadState.ERROR ? <p className="course-sheet__empty">코스를 불러오지 못했습니다.</p> : null}
      {loadState === LoadState.READY && courses.length === 0 ? (
        <p className="course-sheet__empty">준비된 코스가 없습니다.</p>
      ) : null}
      <ul className="course-sheet__list">
        {courses.map((course) => (
          <CourseCardView key={course.id} course={course} onOpen={handleOpenCourse} />
        ))}
      </ul>
    </section>
  );
};
