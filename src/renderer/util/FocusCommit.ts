/** blur 때 입력 중 값(draft)을 반영하는 입력 요소 태그 */
const COMMIT_ON_BLUR_TAGS = ['INPUT', 'TEXTAREA'];

/**
 * 포커스된 입력을 blur해 blur 커밋(draft → 스토어)이 먼저 반영되게 한다.
 * blur 이벤트와 React 핸들러·zustand set은 동기적이므로 이 함수가 끝나면 스토어에 반영돼 있다 (저장 전 호출)
 */
export const commitFocusedInput = (target: Pick<Document, 'activeElement'>): void => {
  const active = target.activeElement as HTMLElement | null;

  if (!active || !COMMIT_ON_BLUR_TAGS.includes(active.tagName)) {
    return;
  }

  active.blur();
};
