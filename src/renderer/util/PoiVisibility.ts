import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';

/** 지도 마커·객체 목록에 내놓지 않는 POI 종류. 주차장은 탈출로 분석의 하산 지점 후보로만 쓴다 */
const HIDDEN_POI_KINDS = new Set<PoiKind>([PoiKind.PARKING]);

export const isVisiblePoi = (poi: Poi): boolean => !HIDDEN_POI_KINDS.has(poi.kind);

export const listVisiblePois = (pois: readonly Poi[]): Poi[] => pois.filter(isVisiblePoi);
