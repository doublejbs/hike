import { PoiKind } from '@shared/model/PoiKind';
import { SacScale } from '@shared/model/SacScale';
import { TrailKind } from '@shared/model/TrailKind';
import { DifficultyGrade } from '@shared/model/DifficultyGrade';
import { GradeBand } from '@renderer/model/GradeBand';
import { ObjectType } from '@renderer/model/ObjectType';
import { IconName } from '@renderer/ui/icon/IconName';

interface ObjectTypeMeta {
  label: string;
  icon: IconName;
  color: string;
}

/** 온톨로지 객체 타입별 표기·아이콘·색 */
export const OBJECT_TYPE_META: Record<ObjectType, ObjectTypeMeta> = {
  [ObjectType.MOUNTAIN]: { label: '산', icon: IconName.MOUNTAIN, color: '#D3D8DE' },
  [ObjectType.ROUTE]: { label: '경로', icon: IconName.ROUTE, color: '#8ABBFF' },
  [ObjectType.WAYPOINT]: { label: '경유점', icon: IconName.WAYPOINT, color: '#8ABBFF' },
  [ObjectType.TRAIL]: { label: '등산로', icon: IconName.TRAIL, color: '#43BF4D' },
  [ObjectType.PEAK]: { label: '봉우리', icon: IconName.PEAK, color: '#F0B726' },
  [ObjectType.HUT]: { label: '대피소', icon: IconName.HUT, color: '#EC9A3C' },
  [ObjectType.SHELTER]: { label: '쉼터', icon: IconName.SHELTER, color: '#AF855A' },
  [ObjectType.SPRING]: { label: '약수터', icon: IconName.SPRING, color: '#13C9BA' },
  [ObjectType.VIEWPOINT]: { label: '전망대', icon: IconName.VIEWPOINT, color: '#BDADFF' },
  [ObjectType.PARKING]: { label: '주차장', icon: IconName.PARKING, color: '#4C90F0' },
  [ObjectType.INFORMATION]: { label: '안내', icon: IconName.INFORMATION, color: '#ABB3BF' },
  [ObjectType.PHOTO]: { label: '사진', icon: IconName.PHOTO, color: '#F5498B' },
  [ObjectType.FIELD_REPORT]: { label: '현장 제보', icon: IconName.WARNING, color: '#EC9A3C' },
};

export const POI_OBJECT_TYPE: Record<PoiKind, ObjectType> = {
  [PoiKind.PEAK]: ObjectType.PEAK,
  [PoiKind.HUT]: ObjectType.HUT,
  [PoiKind.SHELTER]: ObjectType.SHELTER,
  [PoiKind.SPRING]: ObjectType.SPRING,
  [PoiKind.VIEWPOINT]: ObjectType.VIEWPOINT,
  [PoiKind.PARKING]: ObjectType.PARKING,
  [PoiKind.INFORMATION]: ObjectType.INFORMATION,
};

export const SAC_SCALE_META: Record<SacScale, { label: string; code: string; color: string }> = {
  [SacScale.HIKING]: { label: '일반 등산', code: 'T1', color: '#13C9BA' },
  [SacScale.MOUNTAIN_HIKING]: { label: '산악 등산', code: 'T2', color: '#F0B726' },
  [SacScale.DEMANDING_MOUNTAIN_HIKING]: { label: '험한 산악', code: 'T3', color: '#EC9A3C' },
  [SacScale.ALPINE_HIKING]: { label: '알파인', code: 'T4', color: '#FF66A1' },
  [SacScale.DEMANDING_ALPINE_HIKING]: { label: '험한 알파인', code: 'T5', color: '#E76A6E' },
  [SacScale.DIFFICULT_ALPINE_HIKING]: { label: '고난도 알파인', code: 'T6', color: '#E76A6E' },
};

export const TRAIL_KIND_META: Record<TrailKind, { label: string; color: string }> = {
  [TrailKind.PATH]: { label: '오솔길', color: '#E5E8EB' },
  [TrailKind.FOOTWAY]: { label: '보행로', color: '#ABB3BF' },
  [TrailKind.TRACK]: { label: '임도', color: '#C6A07A' },
  [TrailKind.STEPS]: { label: '계단', color: '#BDADFF' },
};

export const DIFFICULTY_META: Record<DifficultyGrade, { label: string; chip: string }> = {
  [DifficultyGrade.EASY]: { label: '쉬움', chip: 'chip--success' },
  [DifficultyGrade.MODERATE]: { label: '보통', chip: 'chip--accent' },
  [DifficultyGrade.HARD]: { label: '어려움', chip: 'chip--warning' },
  [DifficultyGrade.EXPERT]: { label: '전문가', chip: 'chip--danger' },
};

export const GRADE_BAND_META: Record<GradeBand, { label: string; color: string }> = {
  [GradeBand.GENTLE]: { label: '< 8%', color: '#32A467' },
  [GradeBand.MODERATE]: { label: '8–15%', color: '#F0B726' },
  [GradeBand.STEEP]: { label: '15–25%', color: '#EC9A3C' },
  [GradeBand.SEVERE]: { label: '> 25%', color: '#E76A6E' },
};
