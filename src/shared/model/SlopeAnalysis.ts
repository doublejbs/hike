import type { GeoPoint } from './GeoPoint';
import type { GradeBand } from './GradeBand';
import type { SlopeDirection } from './SlopeDirection';

/** 경사 구간 하나의 거리 (F29-A) */
export interface SlopeBandDistance {
  band: GradeBand;
  /** 오르막 거리 (m) */
  upDistance: number;
  /** 내리막 거리 (m) */
  downDistance: number;
  /** 오르막 + 내리막 (m) */
  distance: number;
  /** 전체 대비 비율 (0–1) */
  share: number;
}

/** 경사 구간별 거리 분포 (F29-A) */
export interface SlopeDistribution {
  /** 전체 수평 거리 (m) */
  totalDistance: number;
  /** 항상 완만 → 보통 → 가파름 → 급경사 순서의 4개 */
  bands: SlopeBandDistance[];
}

/** 급경사(|경사| ≥ 25%) 구간 (F29-B) */
export interface SteepSection {
  /** 시작 표본 인덱스 */
  key: number;
  /** 시작·끝 누적 거리 (m) */
  startDistance: number;
  endDistance: number;
  /** 길이 (m) */
  length: number;
  direction: SlopeDirection;
  /** 끝 고도 − 시작 고도 (m) */
  elevationChange: number;
  /** 고도 변화 / 길이 × 100 (%, 부호 있음) */
  averageGrade: number;
  /** 구간 안 조각 |경사| 최댓값 (%) */
  maxGrade: number;
  /** 구간에 든 표본 좌표 (지도 선) */
  path: GeoPoint[];
}

/** 급경사 구간 요약 (F29-B) */
export interface SteepSectionSummary {
  count: number;
  /** 오르막 급경사 합계 길이 (m) */
  upLength: number;
  /** 내리막 급경사 합계 길이 (m) */
  downLength: number;
}
