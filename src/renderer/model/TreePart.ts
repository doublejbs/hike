/** 3D 나무를 이루는 입체 부분 */
export enum TreePart {
  TRUNK = 'trunk',
  /** 맨 위를 뺀 수관 단 */
  CROWN = 'crown',
  /** 맨 위 수관 단 (가까이에서만 그린다) */
  CROWN_TOP = 'crown-top',
}
