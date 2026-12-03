import { WeatherEffectKind } from '@shared/model/WeatherEffectKind';

/** 세기 0–1에 비례하는 입자 수 (화면 100만 px² 기준) */
const RAIN_MIN_DENSITY = 90;
const RAIN_DENSITY_RANGE = 520;
const SNOW_MIN_DENSITY = 60;
const SNOW_DENSITY_RANGE = 360;
const DENSITY_AREA = 1_000_000;
const MAX_PARTICLES = 1400;
/** 빗줄기 낙하 속도 (px/s), 길이 (px), 기울기 (수평/수직) */
const RAIN_MIN_SPEED = 900;
const RAIN_SPEED_RANGE = 500;
const RAIN_MIN_LENGTH = 10;
const RAIN_LENGTH_RANGE = 14;
const RAIN_SLANT = 0.22;
/** 눈송이 낙하 속도 (px/s), 반지름 (px), 좌우 흔들림 */
const SNOW_MIN_SPEED = 22;
const SNOW_SPEED_RANGE = 46;
const SNOW_MIN_RADIUS = 1;
const SNOW_RADIUS_RANGE = 1.8;
const SNOW_SWAY_PX = 18;
const SNOW_SWAY_RATE = 0.9;
/** 안개·강수 연무 불투명도 (최소 + 범위 × 세기) */
const FOG_MIN_ALPHA = 0.14;
const FOG_ALPHA_RANGE = 0.4;
const PRECIPITATION_HAZE_MIN_ALPHA = 0.05;
const PRECIPITATION_HAZE_ALPHA_RANGE = 0.12;
const RAIN_ALPHA = 0.32;
const SNOW_ALPHA = 0.8;
const FULL_TURN = Math.PI * 2;

interface Particle {
  x: number;
  y: number;
  speed: number;
  /** 비: 줄기 길이, 눈: 반지름 */
  size: number;
  phase: number;
}

export interface WeatherScene {
  kind: WeatherEffectKind;
  intensity: number;
  width: number;
  height: number;
  particles: Particle[];
  elapsed: number;
}

const computeParticleCount = (kind: WeatherEffectKind, intensity: number, width: number, height: number): number => {
  const area = (width * height) / DENSITY_AREA;

  if (kind === WeatherEffectKind.RAIN) {
    return Math.min(MAX_PARTICLES, Math.round((RAIN_MIN_DENSITY + RAIN_DENSITY_RANGE * intensity) * area));
  }

  if (kind === WeatherEffectKind.SNOW) {
    return Math.min(MAX_PARTICLES, Math.round((SNOW_MIN_DENSITY + SNOW_DENSITY_RANGE * intensity) * area));
  }

  return 0;
};

const createParticle = (kind: WeatherEffectKind, width: number, height: number): Particle => {
  const isRain = kind === WeatherEffectKind.RAIN;

  return {
    x: Math.random() * width,
    y: Math.random() * height,
    speed: isRain ? RAIN_MIN_SPEED + Math.random() * RAIN_SPEED_RANGE : SNOW_MIN_SPEED + Math.random() * SNOW_SPEED_RANGE,
    size: isRain ? RAIN_MIN_LENGTH + Math.random() * RAIN_LENGTH_RANGE : SNOW_MIN_RADIUS + Math.random() * SNOW_RADIUS_RANGE,
    phase: Math.random() * FULL_TURN,
  };
};

export const createWeatherScene = (kind: WeatherEffectKind, intensity: number, width: number, height: number): WeatherScene => ({
  kind,
  intensity,
  width,
  height,
  particles: Array.from({ length: computeParticleCount(kind, intensity, width, height) }, () =>
    createParticle(kind, width, height),
  ),
  elapsed: 0,
});

/** 입자를 dt(초)만큼 움직인다. 화면 아래로 나가면 위에서 다시 들어온다 */
export const advanceWeatherScene = (scene: WeatherScene, dt: number): void => {
  scene.elapsed += dt;

  scene.particles.forEach((particle) => {
    particle.y += particle.speed * dt;

    if (scene.kind === WeatherEffectKind.RAIN) {
      particle.x -= particle.speed * RAIN_SLANT * dt;
    }

    if (particle.y - particle.size > scene.height) {
      particle.y = -particle.size;
      particle.x = Math.random() * (scene.width * (1 + RAIN_SLANT));
    }

    if (particle.x < -particle.size) {
      particle.x += scene.width + particle.size;
    }
  });
};

const drawHaze = (context: CanvasRenderingContext2D, scene: WeatherScene, alpha: number): void => {
  // 지평선(화면 위쪽 1/3)에서 짙고 발밑으로 갈수록 옅어지는 연무
  const gradient = context.createLinearGradient(0, 0, 0, scene.height);

  gradient.addColorStop(0, `rgba(214, 220, 226, ${alpha * 0.55})`);
  gradient.addColorStop(0.35, `rgba(214, 220, 226, ${alpha})`);
  gradient.addColorStop(1, `rgba(214, 220, 226, ${alpha * 0.25})`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, scene.width, scene.height);
};

/** 현재 상태를 그린다 (context는 CSS px 좌표계로 맞춰져 있어야 한다) */
export const drawWeatherScene = (context: CanvasRenderingContext2D, scene: WeatherScene): void => {
  context.clearRect(0, 0, scene.width, scene.height);

  if (scene.kind === WeatherEffectKind.FOG) {
    drawHaze(context, scene, FOG_MIN_ALPHA + FOG_ALPHA_RANGE * scene.intensity);

    return;
  }

  if (scene.kind === WeatherEffectKind.NONE) {
    return;
  }

  drawHaze(context, scene, PRECIPITATION_HAZE_MIN_ALPHA + PRECIPITATION_HAZE_ALPHA_RANGE * scene.intensity);

  if (scene.kind === WeatherEffectKind.RAIN) {
    context.strokeStyle = `rgba(200, 214, 232, ${RAIN_ALPHA})`;
    context.lineWidth = 1;
    context.beginPath();
    scene.particles.forEach((particle) => {
      context.moveTo(particle.x, particle.y);
      context.lineTo(particle.x + particle.size * RAIN_SLANT, particle.y - particle.size);
    });
    context.stroke();

    return;
  }

  context.fillStyle = `rgba(246, 247, 249, ${SNOW_ALPHA})`;
  context.beginPath();
  scene.particles.forEach((particle) => {
    const x = particle.x + Math.sin(scene.elapsed * SNOW_SWAY_RATE + particle.phase) * SNOW_SWAY_PX * (particle.size / 2);

    context.moveTo(x + particle.size, particle.y);
    context.arc(x, particle.y, particle.size, 0, FULL_TURN);
  });
  context.fill();
};

/** 시간에 따라 움직이는 효과인지 (안개는 정적) */
export const isAnimatedWeather = (kind: WeatherEffectKind): boolean =>
  kind === WeatherEffectKind.RAIN || kind === WeatherEffectKind.SNOW;
