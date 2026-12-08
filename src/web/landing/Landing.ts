import './Landing.css';
import { computeHeroEffect, computeScrollProgress, isNavSolid } from './HeroMotion';
import { resolveLegacyAppRedirect } from './LegacyAppRedirect';

/** 움직임 줄이기 설정 */
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
/** 화면에 이만큼 들어오면 나타나기 시작한다 */
const REVEAL_THRESHOLD = 0.15;
/** 화면 아래쪽 이만큼 앞에서 미리 나타나지 않게 줄이는 여백 */
const REVEAL_ROOT_MARGIN = '0px 0px -8% 0px';
/** 스크립트가 돌고 있음을 CSS에 알리는 루트 클래스 (스크립트 없이도 내용은 보인다) */
const MOTION_READY_CLASS = 'has-motion';
const REVEALED_CLASS = 'is-revealed';
const NAV_SOLID_CLASS = 'is-solid';
const IMAGE_MISSING_ATTRIBUTE = 'data-missing';

/** 이미지 파일이 없거나 깨졌으면 숨겨 깨진 그림 표시 대신 어두운 틀만 보이게 한다 */
const markMissingImage = (image: HTMLImageElement): void => {
  image.setAttribute(IMAGE_MISSING_ATTRIBUTE, '');
};

const watchMissingImages = (): void => {
  for (const image of document.querySelectorAll<HTMLImageElement>('img[data-shot]')) {
    // 스크립트보다 먼저 실패한 이미지
    if (image.complete && image.naturalWidth === 0) {
      markMissingImage(image);
    }

    image.addEventListener('error', () => markMissingImage(image), { once: true });
  }
};

/** 화면에 들어온 요소를 한 번만 떠오르게 한다. 움직임 줄이기면 바로 모두 보인다 */
const setupReveal = (prefersReducedMotion: boolean): void => {
  const targets = document.querySelectorAll<HTMLElement>('[data-reveal]');

  if (prefersReducedMotion || !('IntersectionObserver' in window)) {
    for (const target of targets) {
      target.classList.add(REVEALED_CLASS);
    }

    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add(REVEALED_CLASS);
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: REVEAL_THRESHOLD, rootMargin: REVEAL_ROOT_MARGIN },
  );

  document.documentElement.classList.add(MOTION_READY_CLASS);

  for (const target of targets) {
    observer.observe(target);
  }
};

/** 스크롤에 따라 내비 배경과 히어로 확대·어두워짐을 갱신한다 (프레임당 한 번) */
const setupScrollEffects = (motionQuery: MediaQueryList): void => {
  const nav = document.querySelector<HTMLElement>('[data-nav]');
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  const heroImage = document.querySelector<HTMLElement>('[data-hero-image]');
  const heroDim = document.querySelector<HTMLElement>('[data-hero-dim]');
  let isFrameQueued = false;

  const applyEffects = (): void => {
    isFrameQueued = false;

    const scrollY = window.scrollY;

    nav?.classList.toggle(NAV_SOLID_CLASS, isNavSolid(scrollY));

    if (hero === null || heroImage === null || heroDim === null) {
      return;
    }

    const progress = computeScrollProgress(scrollY, hero.offsetHeight);
    const effect = computeHeroEffect(progress, motionQuery.matches);

    heroImage.style.transform = `scale(${effect.scale.toFixed(4)})`;
    heroDim.style.opacity = effect.dimOpacity.toFixed(3);
  };

  const handleScroll = (): void => {
    if (isFrameQueued) {
      return;
    }

    isFrameQueued = true;
    window.requestAnimationFrame(applyEffects);
  };

  window.addEventListener('scroll', handleScroll, { passive: true });
  window.addEventListener('resize', handleScroll, { passive: true });
  motionQuery.addEventListener('change', handleScroll);
  applyEffects();
};

const startLanding = (): void => {
  const motionQuery = window.matchMedia(REDUCED_MOTION_QUERY);

  watchMissingImages();
  setupReveal(motionQuery.matches);
  setupScrollEffects(motionQuery);
};

// 이전 주소 호환: 앱용 쿼리(결제 복귀·OAuth·구독 화면)로 루트에 오면 쿼리를 유지한 채 /app/으로 넘긴다 (F21)
const legacyAppUrl = resolveLegacyAppRedirect(window.location.href);

if (legacyAppUrl !== null) {
  window.location.replace(legacyAppUrl);
} else {
  startLanding();
}
