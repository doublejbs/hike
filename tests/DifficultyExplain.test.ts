import { describe, expect, it } from 'vitest';
import { DifficultyFactor } from '@shared/model/DifficultyFactor';
import { DifficultyGrade } from '@shared/model/DifficultyGrade';
import { SacScale } from '@shared/model/SacScale';
import { explainDifficulty, rateDifficulty } from '@shared/domain/route/DifficultyRater';

describe('explainDifficulty — 난이도 근거 (F29-C)', () => {
  it('부담 지수와 그 구성(거리 km·상승/100)을 내보낸다', () => {
    const explanation = explainDifficulty({ distance: 8200, ascent: 420 });

    expect(explanation.effort).toBeCloseTo(12.4, 10);
    expect(explanation.distanceEffort).toBeCloseTo(8.2, 10);
    expect(explanation.ascentEffort).toBeCloseTo(4.2, 10);
    expect(explanation.effortGrade).toBe(DifficultyGrade.MODERATE);
    expect(explanation.grade).toBe(DifficultyGrade.MODERATE);
  });

  it('sac_scale이 없으면 하한은 null이고 결정 요인은 부담 지수', () => {
    const explanation = explainDifficulty({ distance: 8200, ascent: 420 });

    expect(explanation.sacFloorGrade).toBeNull();
    expect(explanation.decidedBy).toBe(DifficultyFactor.EFFORT);
  });

  it('결정 요인: 등산로 등급 하한이 더 높으면 SAC_SCALE', () => {
    const explanation = explainDifficulty({
      distance: 2000,
      ascent: 100,
      maxSacScale: SacScale.DEMANDING_MOUNTAIN_HIKING,
    });

    expect(explanation.effortGrade).toBe(DifficultyGrade.EASY);
    expect(explanation.sacFloorGrade).toBe(DifficultyGrade.HARD);
    expect(explanation.grade).toBe(DifficultyGrade.HARD);
    expect(explanation.decidedBy).toBe(DifficultyFactor.SAC_SCALE);
  });

  it('결정 요인: 부담 지수 등급이 더 높으면 EFFORT', () => {
    const explanation = explainDifficulty({ distance: 12000, ascent: 1000, maxSacScale: SacScale.HIKING });

    expect(explanation.effortGrade).toBe(DifficultyGrade.HARD);
    expect(explanation.sacFloorGrade).toBe(DifficultyGrade.EASY);
    expect(explanation.decidedBy).toBe(DifficultyFactor.EFFORT);
  });

  it('결정 요인: 둘이 같으면 BOTH', () => {
    const explanation = explainDifficulty({
      distance: 8000,
      ascent: 600,
      maxSacScale: SacScale.MOUNTAIN_HIKING,
    });

    expect(explanation.effortGrade).toBe(DifficultyGrade.MODERATE);
    expect(explanation.sacFloorGrade).toBe(DifficultyGrade.MODERATE);
    expect(explanation.decidedBy).toBe(DifficultyFactor.BOTH);
  });

  it('다음 등급까지 남은 부담 지수와 그 등급', () => {
    const explanation = explainDifficulty({ distance: 8200, ascent: 420 });

    expect(explanation.effortToNextGrade).toBeCloseTo(3.6, 10);
    expect(explanation.nextGrade).toBe(DifficultyGrade.HARD);
  });

  it('등산로 등급으로 올라간 등급은 그다음 등급 기준으로 남은 부담 지수를 센다', () => {
    const explanation = explainDifficulty({
      distance: 2000,
      ascent: 100,
      maxSacScale: SacScale.DEMANDING_MOUNTAIN_HIKING,
    });

    expect(explanation.effortToNextGrade).toBeCloseTo(25, 10);
    expect(explanation.nextGrade).toBe(DifficultyGrade.EXPERT);
  });

  it('최고 등급이면 다음 등급까지가 null', () => {
    const byEffort = explainDifficulty({ distance: 20000, ascent: 1800 });
    const bySac = explainDifficulty({ distance: 2000, ascent: 100, maxSacScale: SacScale.ALPINE_HIKING });

    expect(byEffort.grade).toBe(DifficultyGrade.EXPERT);
    expect(byEffort.effortToNextGrade).toBeNull();
    expect(byEffort.nextGrade).toBeNull();
    expect(bySac.grade).toBe(DifficultyGrade.EXPERT);
    expect(bySac.effortToNextGrade).toBeNull();
  });

  it.each([
    [{ distance: 7999, ascent: 0 }, DifficultyGrade.EASY],
    [{ distance: 8000, ascent: 0 }, DifficultyGrade.MODERATE],
    [{ distance: 16000, ascent: 0 }, DifficultyGrade.HARD],
    [{ distance: 28000, ascent: 0 }, DifficultyGrade.EXPERT],
    [{ distance: 1000, ascent: 0, maxSacScale: SacScale.MOUNTAIN_HIKING }, DifficultyGrade.MODERATE],
    [{ distance: 1000, ascent: 0, maxSacScale: SacScale.DEMANDING_MOUNTAIN_HIKING }, DifficultyGrade.HARD],
    [{ distance: 1000, ascent: 0, maxSacScale: SacScale.ALPINE_HIKING }, DifficultyGrade.EXPERT],
    [{ distance: 20000, ascent: 0, maxSacScale: SacScale.MOUNTAIN_HIKING }, DifficultyGrade.HARD],
  ])('등급 경계·등산로 등급 하한: %o → %s (rateDifficulty도 같은 등급)', (input, grade) => {
    expect(explainDifficulty(input).grade).toBe(grade);
    expect(rateDifficulty(input)).toBe(grade);
  });
});
