import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { OfflinePackStoragePort } from './port/OfflinePackStoragePort';
import { base64ToBytes, bytesToBase64 } from './util/Base64Bytes';
import { isSafeOfflinePackPath } from './util/OfflinePackPaths';

/** 앱 데이터 폴더 (iOS Application Support 아래 / Android 앱 내부 저장소 — 사용자 파일 앱에 보이지 않는다) */
const DIRECTORY = Directory.Data;

/** OfflinePackPaths가 만든 경로만 통과시킨다 (경로 탈출 방지 — 마지막 방어선) */
const assertSafePath = (path: string): void => {
  if (!isSafeOfflinePackPath(path)) {
    throw new Error('오프라인 팩 경로가 올바르지 않습니다.');
  }
};

/** 플러그인이 "없음"을 오류로 알린다 — 없는 파일 읽기·크기 조회는 null로 바꾼다 */
const readOrNull = async <T>(read: () => Promise<T>): Promise<T | null> => {
  try {
    return await read();
  } catch {
    return null;
  }
};

/** @capacitor/filesystem 앱 데이터 폴더의 offline-packs/ 아래에 쓰는 OfflinePackStoragePort */
export const createOfflinePackStorageAdapter = (): OfflinePackStoragePort => ({
  writeBytes: async (path, bytes) => {
    assertSafePath(path);
    await Filesystem.writeFile({ path, data: bytesToBase64(bytes), directory: DIRECTORY, recursive: true });
  },
  readBytes: async (path) => {
    assertSafePath(path);

    const result = await readOrNull(() => Filesystem.readFile({ path, directory: DIRECTORY }));

    if (result === null) {
      return null;
    }

    // 웹 구현은 Blob을 돌려줄 수 있다
    if (typeof result.data !== 'string') {
      return new Uint8Array(await result.data.arrayBuffer());
    }

    return base64ToBytes(result.data);
  },
  writeText: async (path, text) => {
    assertSafePath(path);
    await Filesystem.writeFile({
      path,
      data: text,
      directory: DIRECTORY,
      encoding: Encoding.UTF8,
      recursive: true,
    });
  },
  readText: async (path) => {
    assertSafePath(path);

    const result = await readOrNull(() =>
      Filesystem.readFile({ path, directory: DIRECTORY, encoding: Encoding.UTF8 }),
    );

    if (result === null) {
      return null;
    }

    return typeof result.data === 'string' ? result.data : await result.data.text();
  },
  getSize: async (path) => {
    assertSafePath(path);

    const stat = await readOrNull(() => Filesystem.stat({ path, directory: DIRECTORY }));

    return stat === null || stat.type !== 'file' ? null : stat.size;
  },
  list: async (path) => {
    assertSafePath(path);

    const result = await readOrNull(() => Filesystem.readdir({ path, directory: DIRECTORY }));

    return result === null ? [] : result.files.map((file) => file.name);
  },
  removeDirectory: async (path) => {
    assertSafePath(path);

    try {
      await Filesystem.rmdir({ path, directory: DIRECTORY, recursive: true });
    } catch {
      // 폴더가 없으면 지울 것이 없다
    }
  },
});
