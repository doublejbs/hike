import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { validateRoutePlan } from '@shared/validation/InputValidator';

const MAX_TEXT_LENGTH = 200;

const readText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' && value.length <= MAX_TEXT_LENGTH ? value.trim() : null;

/**
 * 인기 코스 데이터 파싱 (F33). 항목마다 id·title·summary 문자열과 validateRoutePlan을 통과하는 plan이 있어야 한다.
 * 깨진 항목과 겹치는 id는 버리고 순서는 유지한다 (순수 함수 — 테스트 대상)
 */
export const parseFeaturedCourses = (value: unknown): FeaturedCourse[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const courses: FeaturedCourse[] = [];
  const seenIds = new Set<string>();

  for (const item of value) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }

    const record = item as Record<string, unknown>;
    const id = readText(record.id);
    const title = readText(record.title);
    const summary = readText(record.summary);

    if (id === null || title === null || summary === null || seenIds.has(id)) {
      continue;
    }

    try {
      courses.push({ id, title, summary, plan: validateRoutePlan(record.plan) });
      seenIds.add(id);
    } catch {
      // 검증을 통과하지 못한 코스는 버린다
    }
  }

  return courses;
};

/** 번들의 인기 코스 (동적 import — 좁은 화면에서만 받는다) */
export const loadFeaturedCourses = async (): Promise<FeaturedCourse[]> => {
  const module = await import('./FeaturedCourses.json');

  return parseFeaturedCourses(module.default);
};
