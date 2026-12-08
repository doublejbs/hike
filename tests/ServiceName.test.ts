import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** 저장소 루트 기준 파일 */
const repoPath = (path: string): URL => new URL(`../${path}`, import.meta.url);
const readRepoFile = (path: string): string => readFileSync(repoPath(path), 'utf8');
/** 저장소 루트 절대 경로 (공백·한글 경로도 디코딩된 파일 시스템 경로로) */
const REPO_ROOT = fileURLToPath(repoPath(''));

/** 절대 경로 → 저장소 루트 기준 상대 경로 (구분자는 `/`) */
const toRepoRelativePath = (absolutePath: string): string => relative(REPO_ROOT, absolutePath).split(sep).join('/');

const NEW_APP_ID = 'app.trailstudio';
const NEW_SCHEME = 'trailstudio';
const NEW_NAME = 'Trail Studio';

/** 잔존 검사 대상: src 아래 코드·문서·스타일 확장자 */
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.html', '.css'];
/** 잔존 검사 대상: scripts 아래 스크립트 확장자 */
const SCRIPT_EXTENSIONS = ['.mjs', '.ts', '.js'];
/** 잔존 검사 대상: src 밖 설정 파일 */
const CONFIG_FILES = [
  'capacitor.config.ts',
  'electron-builder.yml',
  'android/app/src/main/res/values/strings.xml',
  'android/app/src/main/AndroidManifest.xml',
  'ios/App/App/Info.plist',
  'build/OgImage.html',
];

/**
 * 바꾸지 않는 내부 식별자 (F23 "바꾸지 않는 것"). 줄에서 이 패턴을 지운 뒤에도 ridgeline이 남으면 잔존이다.
 * - `ridgeline.<접두어>.*` 저장소 키 (실제로 쓰는 접두어만 — `ridgeline.app` 같은 도메인은 걸린다)
 * - `ridgeline.example.*` 테스트용 도메인
 * - `ridgeline_*` DB 함수·트리거, `RIDGELINE_*` 서버 오류 코드, `[RIDGELINE]` 로그 접두어
 * - `ridgeline-(web|mobile|production|trail)-*` Vite 플러그인 이름
 */
const ALLOWED_PATTERNS: RegExp[] = [
  /(?<![\w.])ridgeline\.(?:device-plan-import|subscribe-intent|oauth-flow-id|mobile|billing)\.[\w.-]+/g,
  /(?<![\w.])ridgeline\.example\.[a-z]+/g,
  /\bridgeline_\w+/g,
  /\bRIDGELINE_[A-Z_]+/g,
  /\[RIDGELINE\]/g,
  /\bridgeline-(?:web|mobile|production|trail)-[\w-]+/g,
];

/** 처리방침·약관 개정 이력의 명칭 변경 줄 (옛 이름을 기록으로 남긴다) */
const RENAME_HISTORY_PATTERN = /서비스 명칭 변경\(Ridgeline → Trail Studio\)/g;

/**
 * 파일별로 허용하는 이름 (IndexedDB 이름·지도 스타일 이름·기존 userData 폴더 이름·개정 이력)
 */
const ALLOWED_BY_FILE: Record<string, RegExp[]> = {
  'src/web/public/Privacy.html': [RENAME_HISTORY_PATTERN],
  'src/web/public/Terms.html': [RENAME_HISTORY_PATTERN],
  'src/web/IndexedDbConnection.ts': [/DATABASE_NAME = 'ridgeline'/g, /\(ridgeline\)/g],
  'src/renderer/map/MapStyle.ts': [/name: 'ridgeline'/g],
  'src/main/UserDataPath.ts': [/RIDGELINE/g],
  'scripts/CaptureLandingShots.mjs': [/\b__ridgelineMap\b/g],
  'scripts/RenderAppIcon.mjs': [/'ridgeline-icon-'/g],
  'scripts/RenderTreeSprites.mjs': [/'ridgeline-tree-sprites-profile'/g],
};

const RESIDUE_PATTERN = /ridgeline/i;

/** 허용 패턴을 지운 뒤에도 사용자에게 보이는 옛 이름이 남았는지 */
const hasNameResidue = (line: string, file = ''): boolean => {
  const patterns = [...ALLOWED_PATTERNS, ...(ALLOWED_BY_FILE[file] ?? [])];
  const stripped = patterns.reduce((text, pattern) => text.replace(pattern, ''), line);

  return RESIDUE_PATTERN.test(stripped);
};

/** 디렉터리 아래에서 확장자가 맞는 파일 (저장소 루트 기준 상대 경로) */
const listSourceFiles = (directory: string, extensions: string[] = SOURCE_EXTENSIONS): string[] =>
  readdirSync(repoPath(directory), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && extensions.some((extension) => entry.name.endsWith(extension)))
    .map((entry) => toRepoRelativePath(join(entry.parentPath, entry.name)));

/** 파일들에서 옛 이름이 남은 줄 (`파일:줄번호: 내용`) */
const findResidue = (files: string[]): string[] =>
  files.flatMap((file) =>
    readRepoFile(file)
      .split('\n')
      .flatMap((line, index) => (hasNameResidue(line, file) ? [`${file}:${index + 1}: ${line.trim()}`] : [])),
  );

describe('이름 잔존 검사의 허용 목록 (F23)', () => {
  it.each([
    "'Ridgeline'",
    'RIDGELINE',
    'Ridgeline Plus 구독',
    '<title>Ridgeline</title>',
    "appId: 'com.ridgeline.app'",
    'ridgeline://auth/callback',
    '© Ridgeline',
    "'ridgeline.app'",
    'https://ridgeline.vercel.app',
    'https://ridgeline-beige-chi.vercel.app',
    "'ridgeline.unknown-key.v1'",
    'window.__ridgelineMap',
  ])('%s 는 잔존으로 잡는다', (line) => {
    expect(hasNameResidue(line)).toBe(true);
  });

  it.each([
    "'ridgeline.oauth-flow-id.v1'",
    "'ridgeline.mobile.map-3d.v1'",
    "'ridgeline_list_field_reports'",
    "'RIDGELINE_LIMIT_EXCEEDED'",
    "console.warn('[RIDGELINE] 경고')",
    "name: 'ridgeline-web-csp'",
    "'https://ridgeline.example.app'",
  ])('%s 는 내부 식별자로 허용한다', (line) => {
    expect(hasNameResidue(line)).toBe(false);
  });

  it('IndexedDB·지도 스타일 이름은 그 파일에서만 허용한다', () => {
    expect(hasNameResidue("const DATABASE_NAME = 'ridgeline';", 'src/web/IndexedDbConnection.ts')).toBe(false);
    expect(hasNameResidue("const DATABASE_NAME = 'ridgeline';", 'src/web/Other.ts')).toBe(true);
    expect(hasNameResidue("  name: 'ridgeline',", 'src/renderer/map/MapStyle.ts')).toBe(false);
  });

  it('스크립트 내부 이름은 그 파일에서만 허용한다', () => {
    expect(hasNameResidue('window.__ridgelineMap.resize();', 'scripts/CaptureLandingShots.mjs')).toBe(false);
    expect(hasNameResidue('window.__ridgelineMap.resize();', 'scripts/RenderOgImage.mjs')).toBe(true);
    expect(hasNameResidue("mkdtempSync(path.join(tmpdir(), 'ridgeline-icon-'))", 'scripts/RenderAppIcon.mjs')).toBe(
      false,
    );
  });
});

describe('사용자에게 보이는 옛 이름(Ridgeline)이 남지 않았다 (F23)', () => {
  it('src/**/*.{ts,tsx,html,css}', () => {
    const files = listSourceFiles('src');

    expect(files.length).toBeGreaterThan(50);
    expect(files).toContain('src/web/public/Privacy.html');
    expect(findResidue(files)).toEqual([]);
  });

  it('scripts/**/*.{mjs,ts,js}', () => {
    const files = listSourceFiles('scripts', SCRIPT_EXTENSIONS);

    expect(files).toContain('scripts/CaptureLandingShots.mjs');
    expect(files).toContain('scripts/trail-tiles/TrailTilesVitePlugin.ts');
    expect(findResidue(files)).toEqual([]);
  });

  it('앱·패키징 설정 (capacitor·electron-builder·Android·iOS)·OG 이미지 원본', () => {
    for (const file of CONFIG_FILES) {
      expect(existsSync(repoPath(file))).toBe(true);
    }

    expect(findResidue(CONFIG_FILES)).toEqual([]);
  });
});

describe('새 이름·앱 식별자 (F23)', () => {
  it('Capacitor appId·appName', () => {
    const config = readRepoFile('capacitor.config.ts');

    expect(config).toContain(`appId: '${NEW_APP_ID}'`);
    expect(config).toContain(`appName: '${NEW_NAME}'`);
  });

  it('electron-builder: appId·productName·바로 가기 이름·저작권', () => {
    const yml = readRepoFile('electron-builder.yml');

    expect(yml).toMatch(/^appId: app\.trailstudio\.desktop$/m);
    expect(yml).toMatch(/^productName: Trail Studio$/m);
    expect(yml).toMatch(/^ {2}shortcutName: Trail Studio$/m);
    expect(yml).toMatch(/^copyright: Copyright © 2026 Trail Studio$/m);
  });

  it('Android: applicationId·namespace·문자열·딥링크 스킴·MainActivity 패키지', () => {
    const gradle = readRepoFile('android/app/build.gradle');
    const strings = readRepoFile('android/app/src/main/res/values/strings.xml');
    const manifest = readRepoFile('android/app/src/main/AndroidManifest.xml');
    const activityPath = 'android/app/src/main/java/app/trailstudio/MainActivity.java';

    expect(gradle).toContain(`namespace = "${NEW_APP_ID}"`);
    expect(gradle).toContain(`applicationId "${NEW_APP_ID}"`);
    expect(strings).toContain(`<string name="app_name">${NEW_NAME}</string>`);
    expect(strings).toContain(`<string name="title_activity_main">${NEW_NAME}</string>`);
    expect(strings).toContain(`<string name="package_name">${NEW_APP_ID}</string>`);
    expect(strings).toContain(`<string name="custom_url_scheme">${NEW_APP_ID}</string>`);
    expect(manifest).toContain(`<data android:scheme="${NEW_SCHEME}" android:host="auth" />`);
    expect(existsSync(repoPath(activityPath))).toBe(true);
    expect(readRepoFile(activityPath)).toMatch(/^package app\.trailstudio;$/m);
    expect(existsSync(repoPath('android/app/src/main/java/com/ridgeline'))).toBe(false);
  });

  it('iOS: 번들 ID·표시 이름·URL 스킴', () => {
    const project = readRepoFile('ios/App/App.xcodeproj/project.pbxproj');
    const plist = readRepoFile('ios/App/App/Info.plist');
    const bundleIds = [...project.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map((match) => match[1]);

    expect(bundleIds.length).toBeGreaterThan(0);
    expect(new Set(bundleIds)).toEqual(new Set([NEW_APP_ID]));
    expect(plist).toMatch(new RegExp(`<key>CFBundleDisplayName</key>\\s*<string>${NEW_NAME}</string>`));
    expect(plist).toMatch(
      new RegExp(`<key>CFBundleURLSchemes</key>\\s*<array>\\s*<string>${NEW_SCHEME}</string>\\s*</array>`),
    );
  });

  it.each(['src/web/index.html', 'src/mobile/index.html', 'src/renderer/index.html'])(
    '%s 의 <title>은 새 이름',
    (file) => {
      expect(readRepoFile(file)).toMatch(/<title>(Trail Studio|TRAIL STUDIO)<\/title>/);
    },
  );

  it.each([
    ['src/web/public/Privacy.html', 'Trail Studio 개인정보처리방침'],
    ['src/web/public/Terms.html', 'Trail Studio 이용약관'],
  ])('%s 제목은 새 이름이고 명칭 변경 이력을 남긴다', (file, title) => {
    const html = readRepoFile(file);

    expect(html).toContain(`<title>${title}</title>`);
    expect(html).toContain('서비스 명칭 변경(Ridgeline → Trail Studio)');
  });
});
