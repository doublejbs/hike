// 개발용 도구: 공유 미리보기 이미지 원본(build/OgImage.html)을 1200×630 PNG로 굽고,
// 앱 아이콘(build/Icon.png)으로 웹 파비콘·홈 화면 아이콘을 만든다 (F20).
// 앱 번들에 포함되지 않는다. 설치된 Electron(오프스크린 렌더링)과 macOS sips만 쓴다. 네트워크를 쓰지 않는다.
//
// 사용법:
//   npm run og-image
//   (= electron scripts/RenderOgImage.mjs → src/web/public/OgImage.png, Icon-180.png, Icon-32.png)
/* global process, console */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const SOURCE_HTML = path.join(REPO_ROOT, 'build/OgImage.html');
const SOURCE_ICON_PNG = path.join(REPO_ROOT, 'build/Icon.png');
const PUBLIC_DIR = path.join(REPO_ROOT, 'src/web/public');
const OUTPUT_PNG = path.join(PUBLIC_DIR, 'OgImage.png');
const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
/** 카카오톡 권장(5MB 이하)보다 넉넉히 작게 둔다 */
const MAX_OG_BYTES = 1024 * 1024;
/** 파일명 → 한 변 픽셀 (apple-touch-icon 180, 파비콘 32) */
const ICON_SIZES = [
  ['Icon-180.png', 180],
  ['Icon-32.png', 32],
];

const fail = (message) => {
  console.error(`[RIDGELINE] ${message}`);
  app.exit(1);
};

const renderIcons = () => {
  for (const [fileName, size] of ICON_SIZES) {
    execFileSync(
      'sips',
      ['-z', String(size), String(size), SOURCE_ICON_PNG, '--out', path.join(PUBLIC_DIR, fileName)],
      {
        stdio: ['ignore', 'ignore', 'inherit'],
      },
    );
  }
};

const renderOgImage = async () => {
  const window = new BrowserWindow({
    show: false,
    width: OG_WIDTH,
    height: OG_HEIGHT,
    useContentSize: true,
    webPreferences: { offscreen: true, zoomFactor: 1 },
  });

  try {
    await window.loadFile(SOURCE_HTML);
    // 웹 글꼴과 아이콘 이미지가 모두 그려질 때까지 기다린다
    await window.webContents.executeJavaScript(
      'Promise.all([document.fonts.ready, ...[...document.images].map((image) => image.decode())]).then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))',
    );

    let image = await window.webContents.capturePage({ x: 0, y: 0, width: OG_WIDTH, height: OG_HEIGHT });
    const size = image.getSize();

    // 화면 배율이 1이 아니면 캡처가 커지므로 정확한 크기로 맞춘다
    if (size.width !== OG_WIDTH || size.height !== OG_HEIGHT) {
      image = image.resize({ width: OG_WIDTH, height: OG_HEIGHT, quality: 'best' });
    }

    writeFileSync(OUTPUT_PNG, image.toPNG());
  } finally {
    window.destroy();
  }
};

const main = async () => {
  if (process.platform !== 'darwin') {
    fail('미리보기 이미지 생성은 macOS(sips)에서만 할 수 있습니다.');

    return;
  }

  try {
    await app.whenReady();
    await renderOgImage();
    renderIcons();
  } catch (error) {
    fail(`미리보기 이미지를 만들지 못했습니다: ${error instanceof Error ? error.message : String(error)}`);

    return;
  }

  const bytes = statSync(OUTPUT_PNG).size;

  if (bytes >= MAX_OG_BYTES) {
    fail(
      `OgImage.png가 1MB 이상입니다(${bytes}바이트). build/OgImage.html을 단순하게 고친 뒤 다시 만드세요.`,
    );

    return;
  }

  console.log(
    `[RIDGELINE] 만들었습니다: ${[
      OUTPUT_PNG,
      ...ICON_SIZES.map(([fileName]) => path.join(PUBLIC_DIR, fileName)),
    ]
      .map((file) => path.relative(REPO_ROOT, file))
      .join(', ')} (OgImage ${Math.round(bytes / 1024)}KB)`,
  );
  app.quit();
};

app.on('window-all-closed', () => {
  // 창을 닫아도 종료하지 않는다 — 종료 코드는 main() 결과로 정한다
});

app.disableHardwareAcceleration();
main();
