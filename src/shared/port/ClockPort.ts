/** 시계·지연 포트 (테스트에서 가짜 시계로 바꾼다) */
export interface ClockPort {
  /** 현재 시각 (epoch ms) */
  now: () => number;
  delay: (ms: number) => Promise<void>;
}
