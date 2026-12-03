import type { ClockPort } from './ClockPort';

/** 실제 시계 (Date.now + setTimeout) */
export const SYSTEM_CLOCK: ClockPort = {
  now: () => Date.now(),
  delay: async (ms) => {
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  },
};
