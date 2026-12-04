/** 산림청 산의 정상 위치를 정한 방식 (F18) */
export enum SummitSource {
  /** 이름이 같은 OSM 봉우리 */
  OSM_PEAK = 'osmPeak',
  /** 산림청 산악안전지점 중 정상 지점 */
  KFS_SPOT = 'kfsSpot',
  /** 등산로 점 중 DEM 고도가 가장 높은 점 */
  HIGHEST_VERTEX = 'highestVertex',
}
