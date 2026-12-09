/** 저장(⌘/Ctrl+S·저장 버튼)이 어디에 쓰는지 (F31) */
export enum PlanSaveTarget {
  /** 내 계획 저장소에 평소대로 (내 계획·새 경로·주인이 자기 링크를 연 경우) */
  OWN = 'OWN',
  /** 읽기 전용 공유 계획: 새 id로 내 계획에 복사 */
  COPY = 'COPY',
  /** 수정 가능한 공유 계획: 공유 저장 rpc로 덮어쓰기 */
  SHARED = 'SHARED',
}
