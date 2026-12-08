/** 키 입력을 스스로 처리하는 입력 요소(입력 칸·여러 줄 입력·선택 상자·편집 가능 영역)인지 */
export const isTypingTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
