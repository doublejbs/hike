import { describe, expect, it } from 'vitest';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { ProfileSample } from '@shared/model/ProfileSample';
import { SlopeDirection } from '@shared/model/SlopeDirection';
import { findSteepSections, summarizeSteepSections } from '@shared/domain/route/SlopeAnalysis';

const pointAt = (index: number): GeoPoint => ({ lng: 127, lat: 37 + index * 0.001 });

/** 20 m 간격 표본 (고도 리터럴) */
const makeProfile = (elevations: number[]): ProfileSample[] =>
  elevations.map((elevation, index) => ({ point: pointAt(index), distance: index * 20, elevation }));

/**
 * 평지 → 60% 오르막 3조각 → 평지 3조각 → 60% 오르막 3조각 → 평지.
 * 창 경사: 조각 3–6이 30·45·45·30%, 틈 조각 7–8이 15·15%, 조각 9–12가 30·45·45·30% — 급경사 묶음 사이 틈 40 m
 */
const GAP_40_PROFILE = makeProfile([
  100, 100, 100, 100, 112, 124, 136, 136, 136, 136, 148, 160, 172, 172, 172, 172,
]);
/** 같은 모양에서 가운데 평지가 4조각 — 틈 60 m */
const GAP_60_PROFILE = makeProfile([
  100, 100, 100, 100, 112, 124, 136, 136, 136, 136, 136, 148, 160, 172, 172, 172, 172,
]);
/** 60% 오르막 → 틈 40 m → 60% 내리막 */
const UP_DOWN_PROFILE = makeProfile([
  100, 100, 100, 100, 112, 124, 136, 136, 136, 136, 124, 112, 100, 100, 100, 100,
]);

describe('findSteepSections — 급경사 구간 (F29-B)', () => {
  it('같은 방향 묶음 사이 틈이 40 m 이하면 틈을 포함해 하나로 합친다 — 필드 값', () => {
    const sections = findSteepSections(GAP_40_PROFILE);

    expect(sections).toEqual([
      {
        key: 3,
        startDistance: 60,
        endDistance: 260,
        length: 200,
        direction: SlopeDirection.UP,
        elevationChange: 72,
        averageGrade: 36,
        maxGrade: 45,
        path: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(pointAt),
      },
    ]);
  });

  it('틈이 40 m를 넘으면 따로 둔다 (경로 순서)', () => {
    const sections = findSteepSections(GAP_60_PROFILE);

    expect(sections.map((section) => [section.key, section.startDistance, section.endDistance])).toEqual([
      [3, 60, 140],
      [10, 200, 280],
    ]);
    expect(sections[0]?.elevationChange).toBe(36);
    expect(sections[0]?.averageGrade).toBe(45);
    expect(sections[0]?.maxGrade).toBe(45);
    expect(sections[0]?.path).toEqual([3, 4, 5, 6, 7].map(pointAt));
  });

  it('방향이 다르면 틈이 짧아도 합치지 않는다 — 내리막은 고도 변화·평균 경사가 음수', () => {
    const sections = findSteepSections(UP_DOWN_PROFILE);

    expect(sections.map((section) => section.direction)).toEqual([SlopeDirection.UP, SlopeDirection.DOWN]);
    expect(sections[1]).toMatchObject({
      key: 9,
      startDistance: 180,
      endDistance: 260,
      length: 80,
      elevationChange: -36,
      averageGrade: -45,
      maxGrade: 45,
    });
  });

  it('합친 뒤 40 m 미만이면 버리고, 정확히 40 m는 남긴다', () => {
    // 첫 조각만 30% (20 m) → 버림
    expect(findSteepSections(makeProfile([100, 112, 112, 112, 112, 112, 112]))).toEqual([]);

    // 첫 두 조각 40%·26.7% (40 m) → 남김
    const sections = findSteepSections(makeProfile([100, 116, 116, 116, 116, 116, 116]));

    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({
      key: 0,
      startDistance: 0,
      endDistance: 40,
      length: 40,
      elevationChange: 16,
    });
    expect(sections[0]?.maxGrade).toBeCloseTo(40, 10);
  });

  it('각각 40 m 미만(20 m)인 두 묶음도 틈 40 m 이하로 합쳐지면 남는다 — 합치기가 버리기보다 먼저', () => {
    // 창 경사: 조각 5 = 25%, 조각 6·7 = 15%, 조각 8 = 25% (나머지는 25% 미만)
    const sections = findSteepSections(
      makeProfile([100, 100, 100, 100, 108, 108, 108, 120, 120, 120, 128, 128, 128, 128]),
    );

    expect(sections).toEqual([
      {
        key: 5,
        startDistance: 100,
        endDistance: 180,
        length: 80,
        direction: SlopeDirection.UP,
        elevationChange: 12,
        averageGrade: 15,
        maxGrade: 25,
        path: [5, 6, 7, 8, 9].map(pointAt),
      },
    ]);
  });

  it('세 묶음(각 20 m)이 차례로 합쳐진다', () => {
    // 창 경사: 조각 5 = 25%, 8 = 30%, 11 = 25%, 그 사이 틈은 각 40 m(15%·15%)
    const sections = findSteepSections(
      makeProfile([100, 100, 100, 100, 108, 108, 108, 120, 120, 120, 132, 132, 132, 140, 140, 140, 140]),
    );

    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({
      key: 5,
      startDistance: 100,
      endDistance: 240,
      length: 140,
      elevationChange: 24,
      maxGrade: 30,
    });
    expect(sections[0]?.averageGrade).toBeCloseTo(17.142857, 5);
  });

  it('급경사가 없으면 빈 배열', () => {
    expect(
      findSteepSections(makeProfile([100, 100, 100, 100, 103, 106, 109, 112, 115, 115, 115, 115])),
    ).toEqual([]);
    expect(findSteepSections([])).toEqual([]);
  });
});

describe('summarizeSteepSections — 급경사 요약 (F29-B)', () => {
  it('개수와 오르막·내리막 합계 길이', () => {
    expect(summarizeSteepSections(findSteepSections(UP_DOWN_PROFILE))).toEqual({
      count: 2,
      upLength: 80,
      downLength: 80,
    });
    expect(summarizeSteepSections(findSteepSections(GAP_60_PROFILE))).toEqual({
      count: 2,
      upLength: 160,
      downLength: 0,
    });
  });

  it('급경사가 없으면 모두 0', () => {
    expect(summarizeSteepSections([])).toEqual({ count: 0, upLength: 0, downLength: 0 });
  });
});
