/**
 * 본 화면을 새로 마운트하는 기준 (F12-A).
 * generation이 바뀌면 본 화면을 새로 마운트한다. userId는 지금 로그인된 사용자 id(비로그인이면 null).
 */
export interface ShellKey {
  generation: number;
  userId: string | null;
}

/**
 * 계정 상태가 바뀌었을 때의 본 화면 key.
 * - 처음: 첫 key
 * - 비로그인 → 로그인: 유지 (그리던 경로·선택을 지켜 로그인 뒤 바로 저장할 수 있게)
 * - 로그인 → 로그아웃, 계정 A → B: 새 key (이전 계정의 데이터가 화면에 남지 않게)
 * - 같은 계정·계속 비로그인: 같은 값을 그대로 돌려준다
 */
export const nextShellKey = (previous: ShellKey | null, userId: string | null): ShellKey => {
  if (previous === null) {
    return { generation: 0, userId };
  }

  if (previous.userId === userId) {
    return previous;
  }

  if (previous.userId === null) {
    return { generation: previous.generation, userId };
  }

  return { generation: previous.generation + 1, userId };
};
