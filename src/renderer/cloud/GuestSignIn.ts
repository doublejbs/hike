type GuestSignInListener = () => void;

const listeners = new Set<GuestSignInListener>();

/**
 * 비로그인 → 로그인(본 화면을 다시 마운트하지 않는 전환) 때 함께 부를 처리를 등록한다.
 * 본 화면(useShellBootstrap·useMobileShellState)이 마운트 동안 계획 목록 다시 불러오기 등을 등록한다. 해제 함수를 돌려준다
 */
export const onGuestSignIn = (listener: GuestSignInListener): (() => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/** AccountController가 비로그인 상태에서 새 계정 세션을 열었을 때 부른다 */
export const notifyGuestSignIn = (): void => {
  for (const listener of listeners) {
    listener();
  }
};
