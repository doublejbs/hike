// 개발용 도구: glTF 나무 모델을 8방위 스프라이트 아틀라스(PNG, straight alpha)와 메타데이터로 굽는다.
// 앱 번들에 포함되지 않는다. 설치된 Electron 으로 실행한다.
//
// 사용법:
//   npx electron scripts/RenderTreeSprites.mjs --input <모델 폴더 또는 .gltf> --name <수종 이름> \
//     [--asset-id <polyhaven id>] [--variant <노드 이름>] [--out <출력 폴더>] \
//     [--cell 384x512] [--cells 8] [--pitch 12] [--supersample 4] [--padding 0.02] [--preview <검수용 png>]
//     [--luma-key auto|on|off]  (알파가 빠진 JPEG 잎 텍스처의 검은 배경을 잘라낼지)
//   (환경변수 TREE_SPRITE_INPUT / TREE_SPRITE_NAME / TREE_SPRITE_OUT 도 사용 가능)
/* global process, console, Response */
import { app, BrowserWindow, protocol, session } from 'electron';
import { Buffer } from 'node:buffer';
import { mkdirSync, rmSync } from 'node:fs';
import { readdir, readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { fileURLToPath, URL } from 'node:url';

import { encodePng } from './tree-sprites/PngEncoder.mjs';

const SCHEME = 'treesprite';
const HOST = 'local';
const TIMEOUT_MS = 10 * 60 * 1000;
const READY_POLL_MS = 100;
const READY_POLL_LIMIT = 300;
const METADATA_FILE = 'TreeSprites.json';
const METADATA_CONVENTIONS = {
  cells:
    '셀 i 는 아틀라스 왼쪽부터 i 번째. 카메라가 나무 둘레 방위 azimuthsDeg[i] 에 있음(+Z 에서 시작해 +X 쪽으로, 위에서 볼 때 반시계).',
  pitchDeg: '카메라가 수평 아래로 내려다보는 각도. 직교 투영.',
  anchor: '밑동(줄기 최하단 중심)의 셀 내 정규화 좌표. u 는 왼쪽→오른쪽, v 는 위→아래(0..1).',
  worldUnits:
    'treeHeight/treeWidth/cellWorldWidth/cellWorldHeight 는 원본 모델 단위(미터). 셀 전체를 cellWorld 크기 사각형으로 그리면 원본 비율이 유지됨.',
  alpha: 'straight alpha(프리멀티플라이 아님). 투명 픽셀의 RGB 는 가장자리 색 번짐 + leafColor 로 채움.',
  leafColor: '불투명·초록 계열 픽셀의 선형 평균을 sRGB 0..255 로 표시.',
};
const PREVIEW_BACKGROUNDS = [
  [176, 204, 232],
  [255, 0, 255],
];
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, 'src/renderer/assets/trees');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
};

const parseArgs = (argv) => {
  const args = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];

    if (!token.startsWith('--')) {
      continue;
    }

    const key = token.slice(2);
    const value = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : 'true';

    args[key] = value;

    if (value !== 'true') {
      i += 1;
    }
  }

  return args;
};

const resolveModelFile = async (input) => {
  const absolute = path.resolve(input);
  const info = await stat(absolute);

  if (info.isFile()) {
    return absolute;
  }

  const entries = await readdir(absolute);
  const models = entries.filter((entry) => /\.(gltf|glb)$/i.test(entry));

  if (models.length !== 1) {
    throw new Error(
      `입력 폴더에서 .gltf/.glb 파일을 하나로 특정할 수 없습니다: ${models.join(', ') || '없음'}`,
    );
  }

  return path.join(absolute, models[0]);
};

const buildOptions = async () => {
  const args = parseArgs(process.argv.slice(2));
  const input = args.input ?? process.env.TREE_SPRITE_INPUT;
  const name = args.name ?? process.env.TREE_SPRITE_NAME;

  if (!input || !name) {
    throw new Error('--input <모델 폴더 또는 .gltf> 와 --name <수종 이름> 이 필요합니다.');
  }

  if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) {
    throw new Error(`--name 은 PascalCase 여야 합니다: ${name}`);
  }

  const [cellWidth, cellHeight] = (args.cell ?? '384x512').split('x').map(Number);
  const modelFile = await resolveModelFile(input);

  return {
    name,
    modelFile,
    assetId: args['asset-id'] ?? null,
    previewFile: args.preview ? path.resolve(args.preview) : null,
    outDir: path.resolve(args.out ?? process.env.TREE_SPRITE_OUT ?? DEFAULT_OUT_DIR),
    render: {
      modelUrl: `${SCHEME}://${HOST}/model/${encodeURIComponent(path.basename(modelFile))}`,
      variant: args.variant ?? null,
      cellWidth,
      cellHeight,
      cellCount: Number(args.cells ?? 8),
      pitchDeg: Number(args.pitch ?? 12),
      supersample: Number(args.supersample ?? 4),
      padding: Number(args.padding ?? 0.02),
      lumaKeyMode: args['luma-key'] ?? 'auto',
    },
  };
};

// 검수용: 아틀라스를 하늘색·자홍색 배경 위에 합성해 위아래로 붙인다(알파·헤일로 확인).
const createPreviewPng = (rgba, width, height) => {
  const output = Buffer.alloc(width * height * 2 * 4);

  PREVIEW_BACKGROUNDS.forEach((background, row) => {
    for (let i = 0; i < width * height; i += 1) {
      const alpha = rgba[i * 4 + 3] / 255;
      const outIndex = (row * width * height + i) * 4;

      for (let c = 0; c < 3; c += 1) {
        output[outIndex + c] = Math.round(rgba[i * 4 + c] * alpha + background[c] * (1 - alpha));
      }
      output[outIndex + 3] = 255;
    }
  });

  return encodePng(output, width, height * 2);
};

// 허용된 루트 안의 파일만 읽기 전용으로 제공한다(경로 이탈 차단).
const registerFileProtocol = (roots) => {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    const segments = decodeURIComponent(url.pathname).split('/').filter(Boolean);
    const root = roots[segments[0]];

    if (url.host !== HOST || !root) {
      return new Response('찾을 수 없음', { status: 404 });
    }

    const target = path.resolve(root, ...segments.slice(1));

    if (!target.startsWith(root + path.sep)) {
      return new Response('금지됨', { status: 403 });
    }

    try {
      const data = await readFile(target);
      const contentType = MIME_TYPES[path.extname(target).toLowerCase()] ?? 'application/octet-stream';

      return new Response(data, { headers: { 'content-type': contentType } });
    } catch {
      return new Response('찾을 수 없음', { status: 404 });
    }
  });
};

// 로컬 스킴 외의 요청(네트워크)은 모두 차단한다.
const blockNetwork = () => {
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith(`${SCHEME}://`) && !details.url.startsWith('devtools://') });
  });
};

const waitForRenderer = async (window) => {
  for (let i = 0; i < READY_POLL_LIMIT; i += 1) {
    const ready = await window.webContents.executeJavaScript('Boolean(window.spriteRendererReady)');

    if (ready) {
      return;
    }

    await new Promise((resolve) => {
      setTimeout(resolve, READY_POLL_MS);
    });
  }

  throw new Error('렌더러 모듈이 준비되지 않았습니다.');
};

const updateMetadata = async (outDir, name, entry) => {
  const file = path.join(outDir, METADATA_FILE);
  let metadata = { version: 1, generator: 'scripts/RenderTreeSprites.mjs', species: {} };

  try {
    metadata = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    // 처음 생성하는 경우
  }

  metadata.conventions = METADATA_CONVENTIONS;
  metadata.species = { ...metadata.species, [name]: entry };
  metadata.species = Object.fromEntries(
    Object.entries(metadata.species).sort(([a], [b]) => a.localeCompare(b)),
  );
  await writeFile(file, `${JSON.stringify(metadata, null, 2)}\n`);

  return file;
};

const run = async () => {
  const options = await buildOptions();

  await app.whenReady();
  blockNetwork();
  registerFileProtocol({
    tool: path.join(SCRIPT_DIR, 'tree-sprites'),
    three: path.join(REPO_ROOT, 'node_modules/three'),
    model: path.dirname(options.modelFile),
  });

  const window = new BrowserWindow({
    show: false,
    width: 400,
    height: 400,
    webPreferences: {
      backgroundThrottling: false,
      sandbox: true,
      contextIsolation: false,
      nodeIntegration: false,
    },
  });

  window.webContents.on('console-message', (event) => {
    console.log(`[렌더러] ${event.message}`);
  });

  try {
    await window.loadURL(`${SCHEME}://${HOST}/tool/SpriteRenderer.html`);
    await waitForRenderer(window);
    console.log(`렌더링 시작: ${options.name} ← ${options.modelFile}`);

    const { rgba, meta } = await window.webContents.executeJavaScript(
      `window.renderTreeSprites(${JSON.stringify(options.render)})`,
    );
    const png = encodePng(Buffer.from(rgba), meta.atlasWidth, meta.atlasHeight);
    const imageFile = `${options.name}.png`;

    await mkdir(options.outDir, { recursive: true });
    await writeFile(path.join(options.outDir, imageFile), png);

    if (options.previewFile) {
      await writeFile(
        options.previewFile,
        createPreviewPng(Buffer.from(rgba), meta.atlasWidth, meta.atlasHeight),
      );
      console.log(`미리보기 저장: ${options.previewFile}`);
    }

    const { materials, vertexCount, variantCandidates, ...entry } = meta;
    const metadataFile = await updateMetadata(options.outDir, options.name, {
      image: imageFile,
      source: options.assetId
        ? {
            provider: 'Poly Haven',
            assetId: options.assetId,
            url: `https://polyhaven.com/a/${options.assetId}`,
            license: 'CC0-1.0',
          }
        : null,
      ...entry,
    });

    console.log(`변형 후보: ${variantCandidates.join(', ')} → 사용: ${meta.variant}, 정점 ${vertexCount}`);
    console.log(`재질: ${JSON.stringify(materials)}`);
    console.log(`저장: ${path.join(options.outDir, imageFile)} (${png.length} bytes), ${metadataFile}`);
  } finally {
    window.destroy();
  }
};

// 아래 두 설정은 app ready 이전에 동기적으로 해야 한다.
// 이미 떠 있는 앱과 프로필이 겹치지 않도록 임시 userData 를 쓴다.
// Chromium 이 종료 직전에 프로필을 다시 쓰므로 고정 경로를 재사용하고 시작 시 비운다(누적 방지).
const USER_DATA_DIR = path.join(tmpdir(), 'ridgeline-tree-sprites-profile');

rmSync(USER_DATA_DIR, { recursive: true, force: true });
mkdirSync(USER_DATA_DIR, { recursive: true });

app.setPath('userData', USER_DATA_DIR);
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const finish = (code) => {
  clearTimeout(guard);
  rmSync(USER_DATA_DIR, { recursive: true, force: true });
  app.exit(code);
};

const guard = setTimeout(() => {
  console.error('시간 초과로 종료합니다.');
  rmSync(USER_DATA_DIR, { recursive: true, force: true });
  app.exit(2);
}, TIMEOUT_MS);

app.on('window-all-closed', () => {
  // 작업 종료는 run() 결과로 처리한다.
});

// 최상위 await 를 쓰면 메인 모듈 평가가 끝나지 않아 ready 가 오지 않으므로 Promise 체인으로 실행한다.
run()
  .then(() => {
    finish(0);
  })
  .catch((error) => {
    console.error(`실패: ${error instanceof Error ? error.stack : error}`);
    finish(1);
  });
