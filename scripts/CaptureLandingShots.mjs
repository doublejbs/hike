// 개발용 도구: 소개 페이지(F21)에 쓸 앱 화면 캡처를 공개 웹 앱에서 찍어 WebP로 저장한다.
// 앱 번들에 포함되지 않는다. 설치된 Electron(오프스크린 렌더링)만 쓰며 네트워크(공개 웹 앱·지도 타일)가 필요하다.
//
// - 매번 새 비영속 세션(게스트)으로 연다 — 로그인 정보·개인 데이터가 화면에 나오지 않는다.
// - 유료(Plus) 기능 잠금은 건드리지 않는다. 그래서 기상·일조 탭(Plus 전용)은 찍지 않는다.
// - 지도 카메라를 다루기 위해 내려받은 앱 번들에서 MapLibre 지도 인스턴스를 window.__ridgelineMap으로 노출한다
//   (이 스크립트의 세션 안에서만, 메모리에서만 바꾼다).
//
// 사용법:
//   npm run capture-landing
//   (= electron scripts/CaptureLandingShots.mjs → src/web/public/landing/*.webp)
//   CAPTURE_URL=https://<사이트>/app/ npm run capture-landing   # 앱 주소가 바뀌었을 때
//   CAPTURE_ONLY=Hero,Route npm run capture-landing              # 일부만 다시 찍기 (Terrain·Route는 항상 먼저 거친다)
/* global process, console, setTimeout, URL, Response, Buffer */
import { app, BrowserWindow, session } from 'electron';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const OUTPUT_DIR = path.join(REPO_ROOT, 'src/web/public/landing');
// 앱은 /app/에 있다 (F21). 소개 페이지가 배포되기 전 사이트라면 CAPTURE_URL=https://ridgeline-beige-chi.vercel.app/ 처럼 루트를 지정한다
const DEFAULT_CAPTURE_URL = 'https://ridgeline-beige-chi.vercel.app/app/';
const CAPTURE_URL = process.env.CAPTURE_URL || DEFAULT_CAPTURE_URL;
const ONLY = (process.env.CAPTURE_ONLY || '')
  .split(',')
  .map((name) => name.trim())
  .filter(Boolean);

/** 데스크탑 캡처: CSS 1600×1000을 배율 2로 */
const DESKTOP_WIDTH = 1600;
const DESKTOP_HEIGHT = 1000;
const DESKTOP_SCALE = 2;
/** 히어로·가상 등산: 16:9 */
const WIDE_HEIGHT = 900;
/** 모바일: CSS 390×844를 배율 3으로 */
const MOBILE_WIDTH = 390;
const MOBILE_HEIGHT = 844;
const MOBILE_SCALE = 3;

const MAX_FILE_BYTES = 450 * 1024;
const MAX_TOTAL_BYTES = 2.5 * 1024 * 1024;
const WEBP_QUALITIES = [0.82, 0.76, 0.7, 0.64, 0.58];

/** MapLibre Map#_setupContainer 안의 문자열 — 여기서 지도 인스턴스를 window에 노출한다 */
const MAP_HOOK_PATTERN = /(\w+)\.classList\.add\(`maplibregl-map`\);/;

/** 설악산: 오색 → 대청봉 → 희운각 방향 (등산로 꼭짓점 좌표 — 스냅 반경 150 m 안) */
const MOUNTAIN_NAME = '설악산';
const ROUTE_WAYPOINTS = [
  [128.4487, 38.0864],
  [128.4569, 38.1039],
  [128.4653, 38.1192],
  [128.4644, 38.1345],
];
/** 카메라: center [lng, lat], zoom, pitch, bearing */
const TERRAIN_CAMERA = { center: [128.4653, 38.1192], zoom: 13.4, pitch: 62, bearing: -28 };
const ROUTE_CAMERA = { center: [128.4585, 38.1085], zoom: 13.35, pitch: 60, bearing: -22 };
const HERO_CAMERA = { center: [128.48, 38.13], zoom: 12.8, pitch: 76, bearing: 250 };
const FLYTHROUGH_CAMERA = { center: [128.455, 38.142], zoom: 14.6, pitch: 78, bearing: 305 };
const MOBILE_CAMERA = { center: [128.4585, 38.108], zoom: 13.1, pitch: 58, bearing: -15 };

/** 앱 화면을 숨기고 지도만 창 가득 채우는 CSS (히어로·가상 등산·모바일) */
const MAP_ONLY_CSS = `
  .map-stage__canvas { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; z-index: 2147483000 !important; }
  .map-overlays, .maplibregl-control-container, .maplibregl-marker, .maplibregl-popup { display: none !important; }
`;
/** 항상 숨김: 토스트 */
const BASE_CSS = '.toast-stack { display: none !important; }';

const delay = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const log = (message) => {
  console.log(`[RIDGELINE] ${message}`);
};

const fail = (message) => {
  console.error(`[RIDGELINE] ${message}`);
  app.exit(1);
};

const shouldCapture = (name) => ONLY.length === 0 || ONLY.includes(name);

/** 세션의 https 요청을 그대로 넘기되, 앱 JS 번들에서는 지도 인스턴스를 노출하는 한 줄을 더한다 */
const installMapHook = (captureSession) => {
  const state = { isHooked: false };

  captureSession.protocol.handle('https', async (request) => {
    const response = await captureSession.fetch(request, { bypassCustomProtocolHandlers: true });
    const url = new URL(request.url);
    const isAppScript = url.origin === new URL(CAPTURE_URL).origin && url.pathname.endsWith('.js');

    if (!isAppScript || !response.ok) {
      return response;
    }

    const source = await response.text();

    if (!MAP_HOOK_PATTERN.test(source)) {
      return new Response(source, { status: response.status, headers: response.headers });
    }

    state.isHooked = true;

    const patched = source.replace(MAP_HOOK_PATTERN, (match) => `${match}window.__ridgelineMap=this;`);

    return new Response(patched, { status: response.status, headers: response.headers });
  });

  return state;
};

const createWindow = (captureSession, width, height, scale) =>
  new BrowserWindow({
    show: false,
    width: width * scale,
    height: height * scale,
    useContentSize: true,
    webPreferences: { offscreen: true, session: captureSession, zoomFactor: scale },
  });

/** WebP 인코딩 전용 빈 창 (CSP 없음, 네트워크 없음) */
const createEncoder = async () => {
  const encoder = new BrowserWindow({
    show: false,
    width: 64,
    height: 64,
    webPreferences: { offscreen: true },
  });

  await encoder.loadURL('about:blank');

  return encoder;
};

const encodeWebp = async (encoder, image, outputWidth) => {
  const size = image.getSize();
  const resized =
    outputWidth && size.width > outputWidth ? image.resize({ width: outputWidth, quality: 'best' }) : image;
  const pngDataUrl = resized.toDataURL();

  for (const quality of WEBP_QUALITIES) {
    const webpDataUrl = await encoder.webContents.executeJavaScript(`
      new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          canvas.getContext('2d').drawImage(image, 0, 0);
          resolve(canvas.toDataURL('image/webp', ${quality}));
        };
        image.onerror = () => reject(new Error('PNG를 읽지 못했습니다'));
        image.src = ${JSON.stringify(pngDataUrl)};
      })
    `);
    const buffer = Buffer.from(webpDataUrl.split(',')[1], 'base64');

    if (buffer.length <= MAX_FILE_BYTES) {
      return { buffer, quality, size: resized.getSize() };
    }
  }

  throw new Error(`WebP가 ${MAX_FILE_BYTES}바이트를 넘습니다 — 출력 폭을 줄이세요`);
};

const createPageDriver = (window) => {
  const run = (code) => window.webContents.executeJavaScript(code, true);

  /** 지도가 idle(타일·지형 모두 그림)이 될 때까지 기다린 뒤 조금 더 쉰다 */
  const waitForMapIdle = async (settleMs = 2500, timeoutMs = 45000) => {
    const result = await run(`
      new Promise((resolve) => {
        const map = window.__ridgelineMap;
        if (!map) { resolve('no-map'); return; }
        const timer = setTimeout(() => resolve('timeout'), ${timeoutMs});
        const check = () => {
          if (map.loaded() && map.areTilesLoaded()) { clearTimeout(timer); resolve('idle'); return; }
          map.once('idle', check);
        };
        map.triggerRepaint();
        setTimeout(check, 300);
      })
    `);

    await delay(settleMs);

    return result;
  };

  /** 카메라를 옮기고, 먼 타일까지 다 그려지도록 idle을 두 번 기다린다 */
  const setCamera = async (camera) => {
    await run(`window.__ridgelineMap.jumpTo(${JSON.stringify(camera)}); true`);
    await waitForMapIdle();

    return waitForMapIdle(3000);
  };

  const waitFor = async (code, timeoutMs = 60000) => {
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      if (await run(code)) {
        return;
      }

      await delay(500);
    }

    throw new Error(`기다리던 상태가 되지 않았습니다: ${code.slice(0, 80)}`);
  };

  /** CSS 좌표를 창 좌표(배율 곱)로 바꿔 실제 마우스 클릭을 보낸다 */
  const clickAt = async (x, y, scale) => {
    const point = { x: Math.round(x * scale), y: Math.round(y * scale) };

    window.webContents.sendInputEvent({ type: 'mouseMove', ...point });
    await delay(80);
    window.webContents.sendInputEvent({ type: 'mouseDown', ...point, button: 'left', clickCount: 1 });
    await delay(60);
    window.webContents.sendInputEvent({ type: 'mouseUp', ...point, button: 'left', clickCount: 1 });
  };

  const clickButtonByText = (text, scope = 'document') =>
    run(`(() => {
      const button = [...${scope}.querySelectorAll('button')].find((element) => element.textContent.trim() === ${JSON.stringify(text)});
      if (!button) { return false; }
      button.click();
      return true;
    })()`);

  return { run, waitForMapIdle, setCamera, waitFor, clickAt, clickButtonByText };
};

const selectMountain = async (driver) => {
  const isClicked = await driver.run(`(() => {
    const title = [...document.querySelectorAll('.mountain-row .list-row__title')].find((element) => element.textContent.trim() === ${JSON.stringify(MOUNTAIN_NAME)});
    if (!title) { return false; }
    title.closest('button').click();
    return true;
  })()`);

  if (!isClicked) {
    throw new Error(`산 목록에서 ${MOUNTAIN_NAME}을 찾지 못했습니다`);
  }

  // 선택하면 flyTo와 등산로 불러오기가 이어진다
  await driver.waitFor(
    `(() => { const map = window.__ridgelineMap; const source = map && map.getSource('trails'); const data = source && source._data; const features = data && (data.geojson || data).features; return Boolean(features && features.length > 0); })()`,
  );
  await delay(4000);
};

/** 인스펙터 "경유점 N" 머리글의 N (경로가 없으면 0) */
const READ_WAYPOINT_COUNT = `() => {
  const heading = [...document.querySelectorAll('*')].find((element) => element.children.length === 0 && element.textContent.trim() === '경유점');
  const match = heading ? heading.parentElement.textContent.match(/(\\d+)\\s*$/) : null;
  return match ? Number(match[1]) : 0;
}`;

const planRoute = async (driver, scale) => {
  await driver.run(`(() => {
    const map = window.__ridgelineMap;
    const points = ${JSON.stringify(ROUTE_WAYPOINTS)};
    const lngs = points.map((point) => point[0]);
    const lats = points.map((point) => point[1]);
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 90, pitch: 0, bearing: 0, duration: 0 });
    return true;
  })()`);
  await driver.waitForMapIdle();

  if (!(await driver.clickButtonByText('경로 작성', "document.querySelector('.map-overlays')"))) {
    throw new Error('지도 위 "경로 작성" 버튼을 찾지 못했습니다');
  }

  await delay(800);

  for (const [index, point] of ROUTE_WAYPOINTS.entries()) {
    const screen = await driver.run(`(() => {
      const map = window.__ridgelineMap;
      const rect = map.getContainer().getBoundingClientRect();
      const projected = map.project(${JSON.stringify(point)});
      return { x: projected.x + rect.left, y: projected.y + rect.top };
    })()`);

    await driver.clickAt(screen.x, screen.y, scale);

    try {
      await driver.waitFor(`(${READ_WAYPOINT_COUNT})() >= ${index + 1}`, 15000);
    } catch {
      throw new Error(
        `${index + 1}번째 경유점이 찍히지 않았습니다 (스냅 실패) — ROUTE_WAYPOINTS를 등산로 위로 옮기세요`,
      );
    }

    await delay(1500);
  }

  // 고도 프로파일·경로 분석이 채워졌는지 확인한다
  await driver.waitFor(
    `!document.body.innerText.includes('NO ROUTE') && document.body.innerText.includes('경로 분석')`,
  );

  // 작성 모드를 끈다 (지도 위 안내 문구를 숨기기 위해)
  await driver.clickButtonByText('경로 작성', "document.querySelector('.map-overlays')");
  await delay(800);
};

/** 히어로·가상 등산용 레이어 표시: keep 정규식에 맞는 오버레이 레이어만 남긴다 */
const setOverlayLayers = (driver, keepPattern) =>
  driver.run(`(() => {
    const map = window.__ridgelineMap;
    const keep = ${keepPattern ? `new RegExp(${JSON.stringify(keepPattern)})` : 'null'};
    for (const layer of map.getStyle().layers) {
      if (!/^(trail|east-west|selection|route|poi|photo|label)/.test(layer.id)) { continue; }
      map.setLayoutProperty(layer.id, 'visibility', keep && keep.test(layer.id) ? 'visible' : 'none');
    }
    return true;
  })()`);

const captureShot = async ({ name, window, encoder, outputWidth, rect, results }) => {
  const image = rect ? await window.webContents.capturePage(rect) : await window.webContents.capturePage();
  const { buffer, quality, size } = await encodeWebp(encoder, image, outputWidth);
  const file = path.join(OUTPUT_DIR, `${name}.webp`);

  writeFileSync(file, buffer);
  results.push({ name, file, bytes: buffer.length, size, quality });
  log(`${name}.webp ${size.width}×${size.height} ${Math.round(buffer.length / 1024)}KB (q ${quality})`);
};

const resizeWindow = async (window, driver, width, height, scale) => {
  window.webContents.setZoomFactor(scale);
  window.setContentSize(width * scale, height * scale);
  await delay(1000);
  await driver.run('window.dispatchEvent(new Event("resize")); window.__ridgelineMap.resize(); true');
  await delay(1000);
};

const captureAll = async () => {
  mkdirSync(OUTPUT_DIR, { recursive: true });

  // persist: 접두사가 없는 파티션 = 메모리 전용 세션 (매번 비로그인 게스트)
  const captureSession = session.fromPartition(`capture-landing-${Date.now()}`, { cache: false });
  const hookState = installMapHook(captureSession);
  const window = createWindow(captureSession, DESKTOP_WIDTH, DESKTOP_HEIGHT, DESKTOP_SCALE);
  const encoder = await createEncoder();
  const driver = createPageDriver(window);
  const results = [];

  window.webContents.setFrameRate(30);

  try {
    log(`여는 중: ${CAPTURE_URL}`);
    await window.loadURL(CAPTURE_URL);
    await window.webContents.insertCSS(BASE_CSS, { cssOrigin: 'user' });
    await driver.waitFor(
      'Boolean(window.__ridgelineMap) && document.querySelectorAll(".mountain-row").length > 0',
    );

    if (!hookState.isHooked) {
      throw new Error('앱 번들에서 지도 생성 코드를 찾지 못했습니다 (MapLibre 버전이 바뀌었는지 확인)');
    }

    await driver.waitForMapIdle();
    await driver.run('window.__ridgelineMap.setSourceTileLodParams(3, 20); true');

    // 1) 3D 지형 + 등산로 (앱 화면 전체)
    await selectMountain(driver);
    await driver.setCamera(TERRAIN_CAMERA);

    if (shouldCapture('Terrain')) {
      await captureShot({ name: 'Terrain', window, encoder, outputWidth: 2400, results });
    }

    // 2) 경로 계획·분석 (경유점 4개 → 고도 프로파일·경로 분석 탭)
    await planRoute(driver, DESKTOP_SCALE);
    await driver.setCamera(ROUTE_CAMERA);

    if (shouldCapture('Route')) {
      await captureShot({ name: 'Route', window, encoder, outputWidth: 2400, results });
    }

    // 3) 히어로: 앱 화면 없이 지형만 (16:9)
    const mapOnlyKey = await window.webContents.insertCSS(MAP_ONLY_CSS, { cssOrigin: 'user' });

    await resizeWindow(window, driver, DESKTOP_WIDTH, WIDE_HEIGHT, DESKTOP_SCALE);
    await driver.run('window.__ridgelineMap.setTerrain({ source: "dem-terrain", exaggeration: 1.5 }); true');

    if (shouldCapture('Hero')) {
      await setOverlayLayers(driver, null);
      await driver.setCamera(HERO_CAMERA);
      await captureShot({ name: 'Hero', window, encoder, outputWidth: 2880, results });
    }

    // 4) 가상 등산 느낌의 낮은 시점: 능선을 따라 보는 등산자 눈높이 (계획 경로·등산로만 표시)
    if (shouldCapture('Flythrough')) {
      await setOverlayLayers(driver, '^(route-|trail-casing|trail-line)');
      await driver.setCamera(FLYTHROUGH_CAMERA);
      await captureShot({ name: 'Flythrough', window, encoder, outputWidth: 2560, results });
    }

    // 5) 모바일 폭: 지도 + 계획 경로
    if (shouldCapture('Mobile')) {
      await driver.run(
        'window.__ridgelineMap.setTerrain({ source: "dem-terrain", exaggeration: 1.3 }); true',
      );
      await setOverlayLayers(driver, '^(route-|trail-casing|trail-line|label-peak)');
      await resizeWindow(window, driver, MOBILE_WIDTH, MOBILE_HEIGHT, MOBILE_SCALE);
      await driver.setCamera(MOBILE_CAMERA);
      await captureShot({ name: 'Mobile', window, encoder, outputWidth: 1170, results });
    }

    await window.webContents.removeInsertedCSS(mapOnlyKey);
  } finally {
    window.destroy();
    encoder.destroy();
    await captureSession.clearStorageData();
  }

  return results;
};

const main = async () => {
  try {
    await app.whenReady();

    const results = await captureAll();
    const total = results.reduce((sum, result) => sum + statSync(result.file).size, 0);

    log(
      `완료: ${results.length}장, 합계 ${Math.round(total / 1024)}KB → ${path.relative(REPO_ROOT, OUTPUT_DIR)}`,
    );

    if (total > MAX_TOTAL_BYTES) {
      fail(`합계가 ${Math.round(MAX_TOTAL_BYTES / 1024)}KB를 넘습니다. 출력 폭을 줄이세요.`);

      return;
    }
  } catch (error) {
    fail(`캡처하지 못했습니다: ${error instanceof Error ? error.message : String(error)}`);

    return;
  }

  app.quit();
};

app.on('window-all-closed', () => {
  // 창을 닫아도 종료하지 않는다 — 종료 코드는 main() 결과로 정한다
});

main();
