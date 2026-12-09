/** 행을 골라 지도에 보여 주는 표(탈출로 F28·급경사 구간 F29) 공용 */

/** 행 클래스: 고른 행은 강조 */
export const getSelectableRowClassName = (isSelected: boolean): string =>
  `selectable-table__row${isSelected ? ' selectable-table__row--selected' : ''}`;

/** 클릭이 버튼 안에서 났는지 — 행 클릭(마우스 편의용)은 버튼 안 클릭을 버튼 핸들러에 맡긴다 */
export const isInsideButton = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('button') !== null;
