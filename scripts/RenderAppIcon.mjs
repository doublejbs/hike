// 개발용 도구: 앱 아이콘 원본(build/Icon.svg)으로 1024px PNG와 macOS .icns를 만든다.
// 앱 번들에 포함되지 않는다. macOS 기본 도구(sips, iconutil)만 쓴다.
//
// 사용법:
//   npm run icon
//   (= node scripts/RenderAppIcon.mjs → build/Icon.png, build/Icon.icns)
/* global process, console */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const BUILD_DIR = path.join(REPO_ROOT, 'build');
const SOURCE_SVG = path.join(BUILD_DIR, 'Icon.svg');
const OUTPUT_PNG = path.join(BUILD_DIR, 'Icon.png');
const OUTPUT_ICNS = path.join(BUILD_DIR, 'Icon.icns');
const MASTER_SIZE = 1024;
/** iconutil이 요구하는 iconset 구성: 기본 크기마다 1x·2x */
const ICONSET_BASE_SIZES = [16, 32, 128, 256, 512];

const run = (command, args) => {
  execFileSync(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });
};

/** 루트 <svg>의 width·height를 바꿔 sips가 원하는 해상도로 래스터화하게 한다 (viewBox는 그대로) */
const resizeSvgRoot = (svg, size) =>
  svg.replace(/<svg\b[^>]*>/, (tag) => {
    const withoutSize = tag.replace(/\s(width|height)="[^"]*"/g, '');

    return withoutSize.replace('<svg', `<svg width="${size}" height="${size}"`);
  });

const renderMasterPng = (workDir) => {
  const svg = readFileSync(SOURCE_SVG, 'utf8');
  const sizedSvg = path.join(workDir, 'Icon.svg');

  writeFileSync(sizedSvg, resizeSvgRoot(svg, MASTER_SIZE));
  run('sips', ['-s', 'format', 'png', sizedSvg, '--out', OUTPUT_PNG]);
};

const renderIcns = (workDir) => {
  const iconsetDir = path.join(workDir, 'Icon.iconset');

  mkdirSync(iconsetDir, { recursive: true });

  for (const size of ICONSET_BASE_SIZES) {
    for (const scale of [1, 2]) {
      const pixels = size * scale;
      const name = scale === 1 ? `icon_${size}x${size}.png` : `icon_${size}x${size}@2x.png`;

      run('sips', ['-z', String(pixels), String(pixels), OUTPUT_PNG, '--out', path.join(iconsetDir, name)]);
    }
  }

  run('iconutil', ['-c', 'icns', iconsetDir, '-o', OUTPUT_ICNS]);
};

const renderAppIcon = () => {
  if (process.platform !== 'darwin') {
    console.error('[RIDGELINE] 아이콘 생성은 macOS(sips, iconutil)에서만 할 수 있습니다.');
    process.exit(1);
  }

  const workDir = mkdtempSync(path.join(tmpdir(), 'ridgeline-icon-'));

  try {
    renderMasterPng(workDir);
    renderIcns(workDir);
    console.log(
      `[RIDGELINE] 아이콘을 만들었습니다: ${path.relative(REPO_ROOT, OUTPUT_PNG)}, ${path.relative(REPO_ROOT, OUTPUT_ICNS)}`,
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
};

renderAppIcon();
