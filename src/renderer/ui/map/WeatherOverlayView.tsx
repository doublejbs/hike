import { useRef } from 'react';
import { WeatherEffectKind } from '@shared/model/WeatherEffectKind';
import { useWeatherOverlayState } from './useWeatherOverlayState';

/** 가상 등산 날씨 효과(안개·비·눈) 오버레이. 지도 조작을 가리지 않는다 */
export const WeatherOverlayView = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const kind = useWeatherOverlayState(canvasRef);

  return (
    <canvas
      ref={canvasRef}
      className={`weather-overlay${kind === WeatherEffectKind.NONE ? ' weather-overlay--idle' : ''}`}
      aria-hidden="true"
    />
  );
};
