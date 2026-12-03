import { clamp, lerp } from './MathUtil';

/** 색 채널 [r, g, b] (0–255) */
export type Rgb = [number, number, number];

export const MAX_CHANNEL = 255;

const HEX_RADIX = 16;

/** 0–255 정수 채널로 자르고 반올림한다 */
export const clampChannel = (value: number): number => Math.round(clamp(value, 0, MAX_CHANNEL));

/** `#rrggbb` → [r, g, b]. 읽을 수 없는 채널은 0 */
export const parseHexColor = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), HEX_RADIX) || 0,
  parseInt(hex.slice(3, 5), HEX_RADIX) || 0,
  parseInt(hex.slice(5, 7), HEX_RADIX) || 0,
];

const toHexChannel = (value: number): string => clampChannel(value).toString(HEX_RADIX).padStart(2, '0');

/** [r, g, b] → `#rrggbb` (채널은 0–255로 자르고 반올림) */
export const formatHexColor = (rgb: Rgb): string =>
  `#${toHexChannel(rgb[0])}${toHexChannel(rgb[1])}${toHexChannel(rgb[2])}`;

export const lerpRgb = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
