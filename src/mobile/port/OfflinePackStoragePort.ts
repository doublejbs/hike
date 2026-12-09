/**
 * 오프라인 팩 저장소 포트 (실제 앱: @capacitor/filesystem 앱 데이터 폴더 — OfflinePackStorageAdapter, 테스트: 메모리).
 * 경로는 OfflinePackPaths가 만든 `offline-packs/...` 상대 경로만 받는다 (어댑터가 한 번 더 확인한다)
 */
export interface OfflinePackStoragePort {
  /** 바이너리 파일 쓰기 (덮어쓰기, 상위 폴더는 만든다) */
  writeBytes: (path: string, bytes: Uint8Array) => Promise<void>;
  /** 바이너리 파일 읽기. 없으면 null */
  readBytes: (path: string) => Promise<Uint8Array | null>;
  /** 텍스트(UTF-8) 파일 쓰기 (덮어쓰기, 상위 폴더는 만든다) */
  writeText: (path: string, text: string) => Promise<void>;
  /** 텍스트 파일 읽기. 없으면 null */
  readText: (path: string) => Promise<string | null>;
  /** 파일 크기(바이트). 없으면 null */
  getSize: (path: string) => Promise<number | null>;
  /** 폴더 바로 아래 이름 목록. 폴더가 없으면 빈 배열 */
  list: (path: string) => Promise<string[]>;
  /** 폴더를 통째로 지운다. 없으면 아무 일 없음 */
  removeDirectory: (path: string) => Promise<void>;
}
