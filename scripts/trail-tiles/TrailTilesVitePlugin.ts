import { existsSync } from 'node:fs';
import { cp, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

/** 생성 스크립트 출력 위치 (gitignore) */
const DEFAULT_SOURCE_DIR = resolve('data/trail-tiles/v1');
/** 웹에서 타일을 받는 경로 (resolvePageTrailTileBaseUrl의 `./trail-tiles/v1/`) */
const TRAIL_TILE_URL_PREFIX = '/trail-tiles/v1/';
const TRAIL_TILE_OUTPUT_DIR = 'trail-tiles/v1';
/** 경로 탈출을 막기 위해 슬래시·퍼센트 없는 파일 이름만 받는다 */
const TILE_FILE_NAME_PATTERN = /^[A-Za-z0-9_.-]+\.json$/;
const HTTP_NOT_FOUND = 404;
const MISSING_TILES_WARNING =
  '[RIDGELINE] data/trail-tiles/v1/이 없어 등산로 타일을 빌드에 넣지 않았습니다. `npm run trail-tiles`로 먼저 생성하세요 (docs/ServerSetup.md).';

export interface TrailTilesPluginOptions {
  /** 타일 원본 디렉터리 (기본 data/trail-tiles/v1) */
  sourceDir?: string;
}

/** 타일 경로가 아닌 요청 — 다음 미들웨어로 넘긴다 */
interface UnhandledTrailTileRequest {
  handled: false;
}

/** 타일 경로 요청. 허용하지 않는 파일 이름이면 fileName이 null (404) */
interface HandledTrailTileRequest {
  handled: true;
  fileName: string | null;
}

export type TrailTileRequest = UnhandledTrailTileRequest | HandledTrailTileRequest;

/** 쿼리·해시를 뗀 경로. 정규화(`..` 해석)는 하지 않는다 — 접두사 뒤 이름을 그대로 검사해 탈출을 막는다 */
const stripQuery = (url: string): string => {
  const end = url.search(/[?#]/);

  return end === -1 ? url : url.slice(0, end);
};

/** dev 서버 요청 URL을 해석한다: 접두사 `/trail-tiles/v1/`가 아니면 처리하지 않고, 맞으면 허용하는 파일 이름만 돌려준다 */
export const resolveTrailTileRequest = (url: string): TrailTileRequest => {
  const pathname = stripQuery(url);

  if (!pathname.startsWith(TRAIL_TILE_URL_PREFIX)) {
    return { handled: false };
  }

  const fileName = pathname.slice(TRAIL_TILE_URL_PREFIX.length);

  return { handled: true, fileName: TILE_FILE_NAME_PATTERN.test(fileName) ? fileName : null };
};

/**
 * 등산로 타일(F17)을 웹에 붙인다: dev 서버는 `/trail-tiles/v1/*`를 원본 디렉터리에서 서빙하고,
 * build는 끝날 때 원본 디렉터리를 `<outDir>/trail-tiles/v1/`로 복사한다 (없으면 경고만)
 */
export const createTrailTilesPlugin = ({
  sourceDir = DEFAULT_SOURCE_DIR,
}: TrailTilesPluginOptions = {}): Plugin => {
  let outDir = '';
  let isBuild = false;

  return {
    name: 'ridgeline-trail-tiles',
    configResolved: (config) => {
      outDir = resolve(config.root, config.build.outDir);
      isBuild = config.command === 'build';
    },
    configureServer: (server) => {
      server.middlewares.use((request, response, next) => {
        const resolved: TrailTileRequest =
          request.url === undefined ? { handled: false } : resolveTrailTileRequest(request.url);

        if (!resolved.handled) {
          next();

          return;
        }

        const { fileName } = resolved;

        const sendNotFound = (): void => {
          response.statusCode = HTTP_NOT_FOUND;
          response.end();
        };

        if (fileName === null) {
          sendNotFound();

          return;
        }

        readFile(join(sourceDir, fileName))
          .then((body) => {
            response.setHeader('Content-Type', 'application/json');
            response.setHeader('Cache-Control', 'no-cache');
            response.end(body);
          })
          .catch(sendNotFound);
      });
    },
    closeBundle: async () => {
      if (!isBuild) {
        return;
      }

      if (!existsSync(sourceDir)) {
        console.warn(MISSING_TILES_WARNING);

        return;
      }

      await cp(sourceDir, join(outDir, TRAIL_TILE_OUTPUT_DIR), { recursive: true });
    },
  };
};
