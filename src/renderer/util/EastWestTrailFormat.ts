import type { EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';
import {
  formatEastWestTrailRoute,
  formatEastWestTrailTitle,
} from '@shared/domain/eastwesttrail/EastWestTrail';

const REGION_SEPARATOR = ', ';

/** 목록 행 제목: `N구간` */
export const formatEastWestTrailSectionLabel = (section: EastWestTrailSection): string =>
  `${section.number}구간`;

/** 공식 거리 (km, 소수 1자리 — 열 정렬) */
export const formatEastWestTrailKm = (section: EastWestTrailSection): string => section.officialKm.toFixed(1);

/** 시·군·구 (쉼표로 잇는다) */
export const formatEastWestTrailRegions = (section: EastWestTrailSection): string =>
  section.regions.join(REGION_SEPARATOR);

/** 구간을 연 경로 이름: `동서트레일 N구간 (<시작> → <끝>)` */
export const formatEastWestTrailRouteName = (section: EastWestTrailSection): string =>
  `${formatEastWestTrailTitle(section)} (${formatEastWestTrailRoute(section)})`;

/** 구간 열기 성공 토스트 */
export const formatEastWestTrailLoadedMessage = (section: EastWestTrailSection): string =>
  `${formatEastWestTrailTitle(section)}을 경로로 불러왔습니다.`;

/** 지도에서 동서트레일 선을 눌렀지만 지금 경로를 지키려고 열지 않을 때의 안내 */
export const EAST_WEST_TRAIL_MAP_CLICK_BLOCKED_MESSAGE = '목록에서 구간을 고르면 현재 경로를 바꿉니다.';
