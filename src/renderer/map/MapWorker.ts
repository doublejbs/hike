import { setWorkerUrl } from 'maplibre-gl';
import workerSource from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';

const DEFAULT_EXPORT = /export\s*\{\s*[\w$]+\s+as\s+default\s*\}\s*;?/;

let isConfigured = false;

/**
 * MapLibre 워커를 blob: URL로 띄운다.
 * - 패키지 기본 동작은 import.meta.url 기준으로 워커를 찾는데, file:// 로드에서는 실패한다.
 * - CSP가 워커를 blob:으로만 허용하므로, ESM 워커의 마지막 default export를 제거해 classic 워커로 만든다.
 *   URL 끝의 `#*.cjs`는 MapLibre가 classic 워커로 생성하도록 하는 힌트다.
 */
export const configureMapWorker = (): void => {
  if (isConfigured) {
    return;
  }

  isConfigured = true;

  const isConvertible = DEFAULT_EXPORT.test(workerSource);
  const source = isConvertible ? workerSource.replace(DEFAULT_EXPORT, '') : workerSource;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));

  setWorkerUrl(isConvertible ? `${url}#maplibre-worker.cjs` : url);
};
