import { useMemo } from 'react';
import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { formatDistance, formatDuration } from '@renderer/util/Format';
import { computeCourseStats } from './CompactDisplay';

interface Props {
  course: FeaturedCourse;
  onOpen: (course: FeaturedCourse) => void;
}

/** 인기 코스 카드: 코스 이름·산 이름·거리·누적 상승·예상 시간 */
export const CourseCardView = ({ course, onOpen }: Props) => {
  const stats = useMemo(() => computeCourseStats(course), [course]);

  const handleOpen = () => {
    onOpen(course);
  };

  return (
    <li className="course-card">
      <button type="button" className="course-card__button" onClick={handleOpen}>
        <span className="course-card__mountain">{course.plan.mountain.name}</span>
        <span className="course-card__title">{course.title}</span>
        <span className="course-card__stats num">
          <span>{formatDistance(stats.distance)}</span>
          <span>+{Math.round(stats.ascent).toLocaleString('en-US')} m</span>
          <span>{formatDuration(stats.durationSeconds)}</span>
        </span>
      </button>
    </li>
  );
};
