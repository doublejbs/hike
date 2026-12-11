import { describe, expect, it } from 'vitest';
import { parseFeaturedCourses } from '@renderer/data/FeaturedCourseCatalog';
import FEATURED_COURSES from '@renderer/data/FeaturedCourses.json';
import { CourseSheetMode } from '@renderer/model/CourseSheetMode';
import {
  buildCourseDeparture,
  COURSE_DEPARTURE_HOUR,
  COURSES_BETA_NOTE,
  computeCourseStats,
  describeSignedOutBetaNote,
  resolveCourseSheetMode,
} from '@renderer/ui/compact/CompactDisplay';
import { COMPACT_MAX_WIDTH, isCompactWidth } from '@renderer/util/CompactViewport';

const [FIRST_RAW] = FEATURED_COURSES as unknown[];

describe('isCompactWidth', () => {
  it('767 px 이하만 좁은 화면이다', () => {
    expect(COMPACT_MAX_WIDTH).toBe(767);
    expect(isCompactWidth(375)).toBe(true);
    expect(isCompactWidth(767)).toBe(true);
    expect(isCompactWidth(768)).toBe(false);
  });
});

describe('resolveCourseSheetMode', () => {
  it('가상 등산 중이면 숨기고, 경로가 있으면 요약, 없으면 목록', () => {
    expect(resolveCourseSheetMode({ isFlying: true, hasRoute: true })).toBe(CourseSheetMode.HIDDEN);
    expect(resolveCourseSheetMode({ isFlying: false, hasRoute: true })).toBe(CourseSheetMode.DETAIL);
    expect(resolveCourseSheetMode({ isFlying: false, hasRoute: false })).toBe(CourseSheetMode.COURSES);
  });
});

describe('describeSignedOutBetaNote', () => {
  it('비로그인이고 베타 홍보 중일 때만 문구를 보인다', () => {
    expect(describeSignedOutBetaNote(true, true, COURSES_BETA_NOTE)).toBe(COURSES_BETA_NOTE);
    expect(describeSignedOutBetaNote(false, true, COURSES_BETA_NOTE)).toBeNull();
    expect(describeSignedOutBetaNote(true, false, COURSES_BETA_NOTE)).toBeNull();
  });
});

describe('parseFeaturedCourses', () => {
  it('번들 코스 6개가 모두 검증을 통과하고 지표가 계산된다', () => {
    const courses = parseFeaturedCourses(FEATURED_COURSES);

    expect(courses.map((course) => course.id)).toEqual([
      'bukhansan-baegundae',
      'gwanaksan-yeonjudae',
      'seoraksan-daecheongbong',
      'jirisan-cheonwangbong',
      'hallasan-seongpanak',
      'dobongsan-sinseondae',
    ]);

    for (const course of courses) {
      const stats = computeCourseStats(course);

      expect(stats.distance).toBeGreaterThan(1000);
      expect(stats.ascent).toBeGreaterThan(300);
    }
  });

  it('배열이 아니면 빈 목록', () => {
    expect(parseFeaturedCourses({})).toEqual([]);
  });

  it('깨진 항목·겹치는 id는 버리고 순서를 지킨다', () => {
    const first = FIRST_RAW as Record<string, unknown>;
    const courses = parseFeaturedCourses([
      { ...first, id: 'b' },
      { ...first, id: 'a', plan: { name: 'x' } },
      { ...first, id: '', title: '빈 id' },
      { ...first, id: 'c', summary: 3 },
      { ...first, id: 'b', title: '겹침' },
      { ...first, id: 'a' },
    ]);

    expect(courses.map((course) => course.id)).toEqual(['b', 'a']);
  });
});

describe('buildCourseDeparture', () => {
  it('오늘 현지 시각 10시로 맞춘다', () => {
    const departure = new Date(buildCourseDeparture(new Date(2026, 11, 11, 21, 30)));

    expect(departure.getFullYear()).toBe(2026);
    expect(departure.getMonth()).toBe(11);
    expect(departure.getDate()).toBe(11);
    expect(departure.getHours()).toBe(COURSE_DEPARTURE_HOUR);
    expect(departure.getMinutes()).toBe(0);
  });
});
