import { join } from 'node:path';

/**
 * 이름 변경(F23) 전부터 쓰던 userData 폴더 이름 (계획 파일·조회 캐시·로컬 저장소).
 * 예전에는 `app.whenReady()` 전에 `app.setName('RIDGELINE')`을 불렀고, Electron은 userData를 처음 읽을 때
 * `appData/<현재 앱 이름>`으로 정하므로 개발·패키징 모두 이 폴더를 썼다(package.json `name`·`productName`과 무관).
 * 제품 이름이 바뀌어도 기존 데이터를 그대로 쓰도록 고정한다.
 */
export const LEGACY_USER_DATA_DIR_NAME = 'RIDGELINE';

/** appData 경로(`app.getPath('appData')`)에서 userData 경로를 계산한다 */
export const resolveUserDataPath = (appDataPath: string): string => join(appDataPath, LEGACY_USER_DATA_DIR_NAME);
