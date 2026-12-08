/**
 * 목록(listbox) 위·아래 화살표 이동 뒤의 활성 인덱스. step은 +1(아래)·-1(위).
 * 목록이 비면 -1, 활성 항목이 없으면(-1·범위 밖) 아래는 처음·위는 마지막, 끝에서는 반대쪽 끝으로 돈다.
 */
export const getNextOptionIndex = (current: number, count: number, step: number): number => {
  if (count <= 0) {
    return -1;
  }

  const isActive = current >= 0 && current < count;

  if (!isActive) {
    return step > 0 ? 0 : count - 1;
  }

  return (((current + step) % count) + count) % count;
};
