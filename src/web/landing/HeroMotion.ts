import { clamp, lerp } from '@shared/util/MathUtil';

/** 히어로 이미지가 스크롤 끝까지 커지는 배율 (F21: scale 1 → 1.08) */
export const HERO_MAX_SCALE = 1.08;
/** 히어로 위 검정 덮개의 최대 불투명도 (스크롤할수록 어두워진다) */
export const HERO_MAX_DIM_OPACITY = 0.6;
/** 이 스크롤 위치(px)를 넘으면 내비게이션에 반투명 검정 배경을 깐다 */
export const NAV_SOLID_SCROLL_Y = 16;

/** 히어로 이미지에 적용할 효과 */
export interface HeroEffect {
  /** 이미지 배율 (1 이상) */
  scale: number;
  /** 검정 덮개 불투명도 (0 이상) */
  dimOpacity: number;
}

/** 움직임이 없는 상태 (스크롤 전·움직임 줄이기 설정) */
export const RESTING_HERO_EFFECT: HeroEffect = { scale: 1, dimOpacity: 0 };

/**
 * 스크롤 위치를 0–1 진행률로 바꾼다: distance(px)만큼 스크롤하면 1.
 * 음수·NaN·무한대 스크롤 위치나 0 이하 거리는 0으로 본다 (iOS 고무줄 스크롤의 음수 포함)
 */
export const computeScrollProgress = (scrollY: number, distance: number): number => {
  if (!Number.isFinite(scrollY) || !Number.isFinite(distance) || distance <= 0) {
    return 0;
  }

  return clamp(scrollY / distance, 0, 1);
};

/** 진행률(0–1, 범위 밖이면 잘라 씀)에 따른 히어로 효과. 움직임 줄이기 설정이면 항상 정지 상태 */
export const computeHeroEffect = (progress: number, prefersReducedMotion: boolean): HeroEffect => {
  if (prefersReducedMotion || !Number.isFinite(progress)) {
    return RESTING_HERO_EFFECT;
  }

  const t = clamp(progress, 0, 1);

  return {
    scale: lerp(1, HERO_MAX_SCALE, t),
    dimOpacity: lerp(0, HERO_MAX_DIM_OPACITY, t),
  };
};

/** 내비게이션 배경을 깔지 (맨 위에서는 투명) */
export const isNavSolid = (scrollY: number): boolean => Number.isFinite(scrollY) && scrollY > NAV_SOLID_SCROLL_Y;
