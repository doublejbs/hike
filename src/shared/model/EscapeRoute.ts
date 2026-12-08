import type { ExitKind } from './ExitKind';
import type { GeoPoint } from './GeoPoint';

/** 하산 지점 후보 (F28-A) */
export interface ExitCandidate {
  /** 등산로 그래프 노드 id */
  nodeId: string;
  kind: ExitKind;
  /** 표시 이름 */
  name: string;
  /** 그래프 노드 좌표 */
  point: GeoPoint;
}

/** 탈출로를 확인하는 경로 위 지점 (F28-B) */
export interface EscapeCheckpoint {
  /** 등산로 그래프 노드 id */
  nodeId: string;
  point: GeoPoint;
  /** 경로 시작부터의 누적 거리 (m) */
  distance: number;
  /** 경유점이면 그 순서(0부터), 경로 중간 지점이면 null */
  waypointIndex: number | null;
  /** 경로 구간 위치: legs[legIndex][vertexIndex] (경유점이면 그 경유점에서 시작하는 구간의 0번) */
  legIndex: number;
  vertexIndex: number;
}

/** 확인 지점 하나의 탈출로 (F28-B) */
export interface EscapeRoute {
  checkpoint: EscapeCheckpoint;
  /** 가장 가까운 하산 지점. 그래프에서 닿지 못하면 null */
  exit: ExitCandidate | null;
  /** 확인 지점 → 하산 지점 좌표열. 닿지 못하면 빈 배열 */
  path: GeoPoint[];
  /** 탈출로 거리 (m). 닿지 못하면 null */
  distance: number | null;
  /** 탈출 거리가 가장 긴 확인 지점("하산이 가장 먼 지점")인지 */
  isFarthest: boolean;
}
