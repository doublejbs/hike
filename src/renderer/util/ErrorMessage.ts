/**
 * reject된 window.hike 호출의 에러에서 사용자에게 보여줄 한글 메시지를 꺼낸다.
 * IPC 접두사("Error invoking remote method ...")는 Preload에서 이미 제거한다.
 */
export const toErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (typeof error === 'string' && error) {
    return error;
  }

  return fallback;
};
