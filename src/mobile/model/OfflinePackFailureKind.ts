/** 오프라인 팩 받기 실패 종류 (화면 문구로 바꾼다) */
export enum OfflinePackFailureKind {
  /** 기기가 오프라인이라 시작하지 않았다 */
  OFFLINE = 'offline',
  /** 네트워크 오류·서버 오류가 재시도 뒤에도 이어졌다 */
  NETWORK = 'network',
  /** 기기 저장소에 쓰지 못했다 (공간 부족 등) */
  STORAGE = 'storage',
  /** 계획이 잘못됐거나 id를 파일 이름으로 쓸 수 없다 */
  INVALID_PLAN = 'invalid-plan',
  /** 허용하지 않은 주소(호스트)를 만났다 */
  BLOCKED_URL = 'blocked-url',
  /** 사용자가 취소했다 */
  CANCELLED = 'cancelled',
}
