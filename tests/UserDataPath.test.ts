import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGACY_USER_DATA_DIR_NAME, resolveUserDataPath } from '../src/main/UserDataPath';

const readRepoFile = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('데스크탑 userData 경로 (F23 — 이름이 바뀌어도 기존 폴더를 그대로 쓴다)', () => {
  it('기존 폴더 이름은 이름 변경 전 app.setName 값(RIDGELINE)이다', () => {
    expect(LEGACY_USER_DATA_DIR_NAME).toBe('RIDGELINE');
  });

  it.each([
    ['macOS', '/Users/me/Library/Application Support'],
    ['Windows', 'C:\\Users\\me\\AppData\\Roaming'],
    ['Linux', '/home/me/.config'],
  ])('%s appData 아래의 기존 폴더로 계산한다', (_name, appData) => {
    expect(resolveUserDataPath(appData)).toBe(join(appData, 'RIDGELINE'));
  });

  it('새 제품 이름(Trail Studio)은 경로에 쓰지 않는다', () => {
    expect(resolveUserDataPath('/data')).not.toMatch(/trail/i);
  });

  it('Main.ts가 app.whenReady() 전에 userData를 기존 폴더로 지정한다', () => {
    const source = readRepoFile('src/main/Main.ts');
    const setPathIndex = source.search(
      /app\.setPath\(\s*'userData'\s*,\s*resolveUserDataPath\(\s*app\.getPath\(\s*'appData'\s*\)\s*\)\s*,?\s*\)/,
    );
    const whenReadyIndex = source.search(/await\s+app\.whenReady\(\s*\)/);

    expect(setPathIndex).toBeGreaterThan(-1);
    expect(whenReadyIndex).toBeGreaterThan(-1);
    expect(setPathIndex).toBeLessThan(whenReadyIndex);
  });

  it('창 제목·앱 이름은 새 이름이다', () => {
    expect(readRepoFile('src/main/Main.ts')).toContain("const APP_NAME = 'Trail Studio';");
  });
});
