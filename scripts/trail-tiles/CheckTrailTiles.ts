/**
 * 웹 배포 전 확인 (F17): 빌드 결과의 등산로 타일 폴더에 문제가 있으면 배포하지 않고 멈춘다
 * (매니페스트가 없거나 형식이 틀림, 매니페스트의 칸 파일이 빠짐). npm run deploy:web에서 build 뒤, vercel deploy 전에 실행한다
 */
import { resolve } from 'node:path';
import { listTrailTileProblems } from './TrailTileDirectoryCheck';

const TILE_DIR = resolve('dist-web/trail-tiles/v1');

const problems = await listTrailTileProblems(TILE_DIR);

if (problems.length > 0) {
  console.error('[RIDGELINE] 등산로 타일에 문제가 있어 배포를 멈춥니다.');

  for (const problem of problems) {
    console.error(`  - ${problem}`);
  }

  console.error(
    '  등산로 타일을 다시 만든 뒤 다시 배포하세요: npm run trail-tiles -- --osm <pbf 경로> --kfs <mountain.zip 경로> --out data/trail-tiles',
  );
  console.error('  자세한 절차는 docs/ServerSetup.md의 "등산로 타일" 절을 보세요.');
  process.exitCode = 1;
} else {
  console.log(`[RIDGELINE] 등산로 타일 확인 완료: ${TILE_DIR}`);
}
