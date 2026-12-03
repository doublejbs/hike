import type { RefObject } from 'react';
import { useEffect, useSyncExternalStore } from 'react';
import { WeatherEffectKind } from '@shared/model/WeatherEffectKind';
import { useSceneStore } from '@renderer/state/SceneStore';
import { advanceWeatherScene, createWeatherScene, drawWeatherScene, isAnimatedWeather } from './WeatherParticles';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const MS_PER_SECOND = 1000;
/** 탭 전환 등으로 프레임 간격이 길어져도 입자가 순간 이동하지 않게 묶는다 (초) */
const MAX_FRAME_SECONDS = 0.1;

const subscribeReducedMotion = (onChange: () => void): (() => void) => {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);

  query.addEventListener('change', onChange);

  return () => {
    query.removeEventListener('change', onChange);
  };
};

const getReducedMotion = (): boolean => window.matchMedia(REDUCED_MOTION_QUERY).matches;

/** 사용자의 동작 줄이기 설정 */
const usePrefersReducedMotion = (): boolean => useSyncExternalStore(subscribeReducedMotion, getReducedMotion);

/**
 * 날씨 효과 오버레이 캔버스를 그린다.
 * 비·눈은 rAF로 움직이되 동작 줄이기 설정이면 정지 화면 한 장만 그리고, 탭이 보이지 않으면 rAF를 멈춘다.
 * 컴포넌트가 가상 등산 중에만 마운트되므로 가상 등산이 끝나면 rAF도 정리된다.
 */
export const useWeatherOverlayState = (canvasRef: RefObject<HTMLCanvasElement | null>): WeatherEffectKind => {
  const kind = useSceneStore((state) => state.weatherEffect.kind);
  const intensity = useSceneStore((state) => state.weatherEffect.intensity);
  const isReducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');

    if (!canvas || !context || kind === WeatherEffectKind.NONE) {
      return undefined;
    }

    let scene = createWeatherScene(kind, intensity, canvas.clientWidth, canvas.clientHeight);
    let frameId: number | null = null;
    let lastTime: number | null = null;
    const isAnimated = isAnimatedWeather(kind) && !isReducedMotion;

    const handleFrame = (time: number) => {
      const dt = lastTime === null ? 0 : Math.min(MAX_FRAME_SECONDS, (time - lastTime) / MS_PER_SECOND);

      lastTime = time;
      advanceWeatherScene(scene, dt);
      drawWeatherScene(context, scene);
      frameId = requestAnimationFrame(handleFrame);
    };

    const stopLoop = () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }

      frameId = null;
      lastTime = null;
    };

    const startLoop = () => {
      if (isAnimated && frameId === null && document.visibilityState === 'visible') {
        frameId = requestAnimationFrame(handleFrame);
      }
    };

    const handleResize = () => {
      const ratio = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;

      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      scene = createWeatherScene(kind, intensity, width, height);
      drawWeatherScene(context, scene);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        startLoop();
      } else {
        stopLoop();
      }
    };

    const observer = new ResizeObserver(handleResize);

    observer.observe(canvas);
    handleResize();
    startLoop();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      stopLoop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      context.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [canvasRef, kind, intensity, isReducedMotion]);

  return kind;
};
