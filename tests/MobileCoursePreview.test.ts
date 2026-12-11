import { describe, expect, it } from 'vitest';
import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import featuredCourses from '@renderer/data/FeaturedCourses.json';
import { parseFeaturedCourses } from '@renderer/data/FeaturedCourseCatalog';
import {
  buildCourseFlythroughRoute,
  describeCourseStats,
  FLYTHROUGH_SLIDER_STEPS,
  fromSliderValue,
  toSliderValue,
} from '@mobile/util/MobileCoursePreview';

const courses: FeaturedCourse[] = parseFeaturedCourses(featuredCourses);

describe('buildCourseFlythroughRoute', () => {
  it('모든 인기 코스에서 프로파일과 같은 길이의 늘어나는 누적 시간을 만든다', () => {
    for (const course of courses) {
      const { profile, times } = buildCourseFlythroughRoute(course);

      expect(profile.length).toBeGreaterThan(1);
      expect(times).toHaveLength(profile.length);
      expect(times[0]).toBe(0);
      expect(times.at(-1)).toBeGreaterThan(0);
      expect(profile.at(-1)?.distance).toBeGreaterThan(0);
    }
  });
});

describe('describeCourseStats', () => {
  it('거리 · 누적 상승 · 예상 시간', () => {
    const [first] = courses;

    expect(first).toBeDefined();
    expect(describeCourseStats(first as FeaturedCourse)).toMatch(/^.+ · \+[\d,]+ m · .+$/);
  });
});

describe('진행 막대 변환', () => {
  it('거리와 막대 값을 오가고 범위를 넘지 않는다', () => {
    expect(toSliderValue(500, 1000)).toBe(FLYTHROUGH_SLIDER_STEPS / 2);
    expect(toSliderValue(-10, 1000)).toBe(0);
    expect(toSliderValue(2000, 1000)).toBe(FLYTHROUGH_SLIDER_STEPS);
    expect(toSliderValue(10, 0)).toBe(0);
    expect(fromSliderValue(FLYTHROUGH_SLIDER_STEPS, 1000)).toBe(1000);
    expect(fromSliderValue(-5, 1000)).toBe(0);
  });
});
