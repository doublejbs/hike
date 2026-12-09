import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';
import type { Photo } from '@shared/model/Photo';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import type { ProfileSample } from '@shared/model/ProfileSample';
import type { RouteStats } from '@shared/model/RouteStats';
import type { SacScale } from '@shared/model/SacScale';
import type { Trail } from '@shared/model/Trail';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { computeDistance, computeDistanceToPath, computePathLength } from '@shared/domain/geo/GeoMath';
import { OBJECT_TYPE_META, POI_OBJECT_TYPE, SAC_SCALE_META, TRAIL_KIND_META } from '@renderer/data/ObjectCatalog';
import { LoadState } from '@renderer/model/LoadState';
import type { ObjectRef } from '@renderer/model/ObjectRef';
import { ObjectType } from '@renderer/model/ObjectType';
import type { SnappedWaypoint } from '@renderer/model/SnappedWaypoint';
import { formatCoordinate, formatDateTime, formatDistance, formatDuration, formatElevation } from '@renderer/util/Format';
import { listVisiblePois } from '@renderer/util/PoiVisibility';
import { SAMPLE_STEP_METERS, findSampleIndex } from '@renderer/util/ProfileMath';
import { formatPhotoAttribution, formatPhotoAuthor, formatPhotoLicense, formatPhotoResolution } from '@renderer/util/PhotoText';
import { findParentMountain } from '@renderer/service/ParentMountain';

export interface ObjectProperty {
  key: string;
  value: string;
  isMono?: boolean;
}

export interface ObjectLink {
  ref: ObjectRef;
  label: string;
  detail: string;
  point: GeoPoint;
  /** 사진 링크의 썸네일 URL */
  thumbnailUrl?: string;
  /** 보조 줄 (사진: 저작자 · 라이선스) */
  caption?: string;
}

export interface ObjectLinkGroup {
  title: string;
  links: ObjectLink[];
  /** 링크가 없을 때 보여줄 안내. 없으면 빈 그룹은 숨긴다 */
  emptyText?: string;
}

interface ObjectDescription {
  ref: ObjectRef;
  title: string;
  subtitle: string;
  point: GeoPoint | null;
  properties: ObjectProperty[];
  linkGroups: ObjectLinkGroup[];
  /** 외부 원본 페이지 (OSM 또는 Commons) */
  externalUrl: string;
  externalLabel: string;
  /** 사진 객체일 때 미리보기용 원본 */
  photo?: Photo;
}

interface ObjectContext {
  mountain: Mountain | null;
  /** 등산로·POI의 상위 산 후보 (F25) */
  mountains: Mountain[];
  network: TrailNetwork | null;
  waypoints: SnappedWaypoint[];
  profile: ProfileSample[];
  waypointDistances: number[];
  stats: RouteStats | null;
  maxSacScale: SacScale | undefined;
  routeName: string;
  photos: Photo[];
  photosState: LoadState;
}

const NEARBY_POI_METERS = 500;
const ROUTE_POI_METERS = 100;
const TRAIL_POI_METERS = 150;
const NEAREST_TRAIL_METERS = 400;
/** 가장 가까운 등산로 링크 최대 개수 */
const NEAREST_TRAIL_LINKS = 5;
const MAX_LINKS = 10;
const MOUNTAIN_PEAK_LINKS = 12;
const MOUNTAIN_PHOTO_LINKS = 8;
const ROUTE_PHOTO_METERS = 150;
const NEARBY_PHOTO_METERS = 300;
const NEARBY_PHOTO_LINKS = 6;

/** 등산로 끝점 근처 지명으로 보여 줄 이름 있는 POI까지 최대 거리 (m, F26) */
export const TRAIL_END_PLACE_METERS = 300;

const NO_TRAIL_END_PLACE_TEXT = '이름 있는 지점 없음';
const OSM_LABEL = 'OSM에서 보기';
const COMMONS_LABEL = 'Commons에서 보기';
const PHOTO_EMPTY_TEXT = '이 지역에는 좌표가 등록된 Commons 사진이 없습니다.';
const PHOTO_LOADING_TEXT = '현장 사진을 불러오는 중입니다.';
const PHOTO_ERROR_TEXT = '현장 사진을 불러오지 못했습니다.';

const OSM_BASE = 'https://www.openstreetmap.org';
/** OSM 지도 링크의 확대 수준 */
const OSM_MAP_ZOOM = 16;
/** OSM 링크 좌표의 소수점 자릿수 (약 1 m) */
const OSM_COORDINATE_DIGITS = 5;

const toMapUrl = (point: GeoPoint): string =>
  `${OSM_BASE}/#map=${OSM_MAP_ZOOM}/${point.lat.toFixed(OSM_COORDINATE_DIGITS)}/${point.lng.toFixed(OSM_COORDINATE_DIGITS)}`;

/** 상위 산이 있으면 부제목 앞에 산 이름을 붙인다 (F25) */
const prefixMountainName = (parent: Mountain | null, subtitle: string): string =>
  parent ? `${parent.name} · ${subtitle}` : subtitle;

const describePoiName = (poi: Poi): string => poi.name ?? `이름 없는 ${OBJECT_TYPE_META[POI_OBJECT_TYPE[poi.kind]].label}`;

const describeTrailName = (trail: Trail): string => trail.name ?? `${TRAIL_KIND_META[trail.kind].label} ${trail.id.replace('way/', '#')}`;

/** 점과 등산로 선형 사이의 최소 거리 (선분 기준) */
const computeDistanceToTrail = (point: GeoPoint, trail: Trail): number => computeDistanceToPath(point, trail.points);

const toPoiLink = (poi: Poi, distance: number): ObjectLink => ({
  ref: { type: POI_OBJECT_TYPE[poi.kind], id: poi.id },
  label: describePoiName(poi),
  detail: formatDistance(distance),
  point: poi.point,
});

const toTrailLink = (trail: Trail, detail: string): ObjectLink => ({
  ref: { type: ObjectType.TRAIL, id: trail.id },
  label: describeTrailName(trail),
  detail,
  point: trail.points[Math.floor(trail.points.length / 2)] ?? trail.points[0] ?? { lng: 0, lat: 0 },
});

const toMountainLink = (mountain: Mountain): ObjectLink => ({
  ref: { type: ObjectType.MOUNTAIN, id: mountain.id },
  label: mountain.name,
  detail: formatElevation(mountain.elevation),
  point: mountain.summit,
});

const toPhotoLink = (photo: Photo, distance: number): ObjectLink => ({
  ref: { type: ObjectType.PHOTO, id: photo.id },
  label: photo.title,
  detail: formatDistance(distance),
  point: photo.point,
  thumbnailUrl: photo.thumbnailUrl,
  caption: formatPhotoAttribution(photo),
});

/** 사진 그룹이 비었을 때 안내: 로딩·오류·지역 전체 0장·조건에 맞는 사진 없음을 구분한다 */
const describePhotoEmptyText = (context: ObjectContext, noMatchText: string): string | undefined => {
  if (context.photosState === LoadState.LOADING) {
    return PHOTO_LOADING_TEXT;
  }

  if (context.photosState === LoadState.ERROR) {
    return PHOTO_ERROR_TEXT;
  }

  if (context.photosState === LoadState.READY) {
    return context.photos.length === 0 ? PHOTO_EMPTY_TEXT : noMatchText;
  }

  return undefined;
};

/** 기준 위치에서 maxMeters 이내 사진 (가까운 순) */
const findNearestPhotoLinks = (
  measure: (photo: Photo) => number,
  photos: Photo[],
  maxMeters: number,
  limit: number,
  excludeId?: string,
): ObjectLink[] =>
  photos
    .filter((photo) => photo.id !== excludeId)
    .map((photo) => ({ photo, distance: measure(photo) }))
    .filter((entry) => entry.distance <= maxMeters)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit)
    .map((entry) => toPhotoLink(entry.photo, entry.distance));

const findNearestTrailLinks = (point: GeoPoint, context: ObjectContext): ObjectLink[] =>
  (context.network?.trails ?? [])
    .map((trail) => ({ trail, distance: computeDistanceToTrail(point, trail) }))
    .filter((entry) => entry.distance <= NEAREST_TRAIL_METERS)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, NEAREST_TRAIL_LINKS)
    .map((entry) => toTrailLink(entry.trail, formatDistance(entry.distance)));

const findNearestPoiLinks = (point: GeoPoint, pois: Poi[], maxMeters: number, excludeId?: string): ObjectLink[] =>
  listVisiblePois(pois)
    .filter((poi) => poi.id !== excludeId)
    .map((poi) => ({ poi, distance: computeDistance(point, poi.point) }))
    .filter((entry) => entry.distance <= maxMeters)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, MAX_LINKS)
    .map((entry) => toPoiLink(entry.poi, entry.distance));

const describeMountain = (mountain: Mountain, context: ObjectContext): ObjectDescription => {
  const network = context.network;
  const pois = listVisiblePois(network?.pois ?? []);
  const byDistance = (kinds: PoiKind[], limit: number) =>
    pois
      .filter((poi) => kinds.includes(poi.kind))
      .map((poi) => ({ poi, distance: computeDistance(mountain.summit, poi.point) }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, limit)
      .map((entry) => toPoiLink(entry.poi, entry.distance));
  const totalTrailLength = network?.trails.reduce((sum, trail) => sum + computePathLength(trail.points), 0) ?? 0;
  const linkGroups: ObjectLinkGroup[] = [
    { title: '봉우리', links: byDistance([PoiKind.PEAK], MOUNTAIN_PEAK_LINKS) },
    { title: '대피소·쉼터', links: byDistance([PoiKind.HUT, PoiKind.SHELTER], MAX_LINKS) },
    { title: '약수터·전망대', links: byDistance([PoiKind.SPRING, PoiKind.VIEWPOINT], MAX_LINKS) },
    {
      title: '사진',
      links: findNearestPhotoLinks(
        (photo) => computeDistance(mountain.summit, photo.point),
        context.photos,
        Number.POSITIVE_INFINITY,
        MOUNTAIN_PHOTO_LINKS,
      ),
      emptyText: describePhotoEmptyText(context, PHOTO_EMPTY_TEXT),
    },
  ];

  if (context.stats && context.profile.length >= 2) {
    linkGroups.unshift({
      title: '경로',
      links: [
        {
          ref: { type: ObjectType.ROUTE, id: 'route' },
          label: context.routeName || '현재 경로',
          detail: formatDistance(context.stats.distance),
          point: context.profile[0]!.point,
        },
      ],
    });
  }

  return {
    ref: { type: ObjectType.MOUNTAIN, id: mountain.id },
    title: mountain.name,
    subtitle: mountain.nameEn ?? mountain.region,
    point: mountain.summit,
    properties: [
      { key: '객체 ID', value: mountain.id, isMono: true },
      { key: '지역', value: mountain.region },
      { key: '정상 고도', value: mountain.elevation > 0 ? formatElevation(mountain.elevation) : '—', isMono: true },
      { key: '정상 좌표', value: formatCoordinate(mountain.summit.lat, mountain.summit.lng), isMono: true },
      { key: '등산로', value: network ? `${network.trails.length} ways · ${formatDistance(totalTrailLength)}` : '—', isMono: true },
      { key: 'POI', value: network ? `${pois.length} nodes` : '—', isMono: true },
      { key: '데이터 시각', value: network ? formatDateTime(new Date(network.fetchedAt)) : '—', isMono: true },
      {
        key: '현장 사진',
        value: context.photosState === LoadState.READY ? `${context.photos.length} files` : '—',
        isMono: true,
      },
    ],
    linkGroups,
    externalLabel: OSM_LABEL,
    externalUrl: toMapUrl(mountain.summit),
  };
};

const describePoi = (poi: Poi, context: ObjectContext): ObjectDescription => {
  const nearestTrails = findNearestTrailLinks(poi.point, context);
  const type = POI_OBJECT_TYPE[poi.kind];
  const parent = findParentMountain({ points: [poi.point] }, context.mountains, context.mountain);
  const linkGroups: ObjectLinkGroup[] = [
    { title: '가까운 등산로', links: nearestTrails },
    { title: '인근 객체', links: findNearestPoiLinks(poi.point, context.network?.pois ?? [], NEARBY_POI_METERS, poi.id) },
  ];

  if (parent) {
    linkGroups.unshift({ title: '상위 산', links: [toMountainLink(parent)] });
  }

  return {
    ref: { type, id: poi.id },
    title: describePoiName(poi),
    subtitle: prefixMountainName(parent, OBJECT_TYPE_META[type].label),
    point: poi.point,
    properties: [
      { key: 'OSM ID', value: poi.id, isMono: true },
      { key: '종류', value: `${OBJECT_TYPE_META[type].label} (${poi.kind})` },
      { key: '산', value: parent?.name ?? '—' },
      { key: '좌표', value: formatCoordinate(poi.point.lat, poi.point.lng), isMono: true },
      { key: '고도 (OSM)', value: poi.elevation !== undefined ? formatElevation(poi.elevation) : '—', isMono: true },
      {
        key: '정상까지',
        value: parent ? formatDistance(computeDistance(poi.point, parent.summit)) : '—',
        isMono: true,
      },
    ],
    linkGroups,
    externalLabel: OSM_LABEL,
    externalUrl: `${OSM_BASE}/${poi.id}`,
  };
};

/** 끝점에서 300 m 안의 이름 있는 POI 중 가장 가까운 것: `이름 · 종류 · 거리` (F26) */
const describeTrailEndPlace = (point: GeoPoint | undefined, pois: Poi[]): string => {
  if (!point) {
    return NO_TRAIL_END_PLACE_TEXT;
  }

  const nearest = pois
    .filter((poi) => poi.name)
    .map((poi) => ({ poi, distance: computeDistance(point, poi.point) }))
    .filter((entry) => entry.distance <= TRAIL_END_PLACE_METERS)
    .reduce<{ poi: Poi; distance: number } | null>(
      (best, entry) => (best === null || entry.distance < best.distance ? entry : best),
      null,
    );

  if (!nearest) {
    return NO_TRAIL_END_PLACE_TEXT;
  }

  const typeLabel = OBJECT_TYPE_META[POI_OBJECT_TYPE[nearest.poi.kind]].label;

  return `${describePoiName(nearest.poi)} · ${typeLabel} · ${formatDistance(nearest.distance)}`;
};

interface ConnectedTrailGroups {
  start: Trail[];
  end: Trail[];
  middle: Trail[];
}

/**
 * 노드를 공유하는 다른 등산로를 끝별로 나눈다 (F26): 첫 노드 공유 → 시작 쪽, 마지막 노드 공유 → 끝 쪽, 그 밖 → 중간.
 * 한 등산로는 한 그룹에만 넣고(시작 쪽 우선), 양 끝이 같은 노드(고리)면 시작 쪽에만 넣는다
 */
const groupConnectedTrails = (trail: Trail, trails: Trail[]): ConnectedTrailGroups => {
  const startId = trail.nodeIds[0];
  const endId = trail.nodeIds.at(-1);
  const nodeSet = new Set(trail.nodeIds);
  const groups: ConnectedTrailGroups = { start: [], end: [], middle: [] };

  for (const candidate of trails) {
    if (candidate.id === trail.id || !candidate.nodeIds.some((nodeId) => nodeSet.has(nodeId))) {
      continue;
    }

    const candidateNodes = new Set(candidate.nodeIds);

    if (startId !== undefined && candidateNodes.has(startId)) {
      groups.start.push(candidate);
    } else if (endId !== undefined && candidateNodes.has(endId)) {
      groups.end.push(candidate);
    } else {
      groups.middle.push(candidate);
    }
  }

  return groups;
};

const toConnectedTrailLinks = (trails: Trail[]): ObjectLink[] =>
  trails.slice(0, MAX_LINKS).map((candidate) => toTrailLink(candidate, formatDistance(computePathLength(candidate.points))));

const describeTrail = (trail: Trail, context: ObjectContext): ObjectDescription => {
  const trails = context.network?.trails ?? [];
  const pois = context.network?.pois ?? [];
  const connected = groupConnectedTrails(trail, trails);
  const connectedCount = connected.start.length + connected.end.length + connected.middle.length;
  const nearPois = listVisiblePois(pois)
    .map((poi) => ({ poi, distance: computeDistanceToTrail(poi.point, trail) }))
    .filter((entry) => entry.distance <= TRAIL_POI_METERS)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, MAX_LINKS)
    .map((entry) => toPoiLink(entry.poi, entry.distance));
  const sac = trail.sacScale ? SAC_SCALE_META[trail.sacScale] : null;
  const parent = findParentMountain({ id: trail.id, points: trail.points }, context.mountains, context.mountain);
  const linkGroups: ObjectLinkGroup[] = [
    { title: '시작 쪽 연결 등산로', links: toConnectedTrailLinks(connected.start) },
    { title: '끝 쪽 연결 등산로', links: toConnectedTrailLinks(connected.end) },
    { title: '중간에서 갈라지는 등산로', links: toConnectedTrailLinks(connected.middle) },
    { title: '등산로 인근 객체', links: nearPois },
  ];

  if (parent) {
    linkGroups.unshift({ title: '상위 산', links: [toMountainLink(parent)] });
  }

  return {
    ref: { type: ObjectType.TRAIL, id: trail.id },
    title: describeTrailName(trail),
    subtitle: prefixMountainName(parent, sac ? `${sac.code} ${sac.label}` : TRAIL_KIND_META[trail.kind].label),
    point: trail.points[Math.floor(trail.points.length / 2)] ?? null,
    properties: [
      { key: 'OSM ID', value: trail.id, isMono: true },
      { key: '종류', value: `${TRAIL_KIND_META[trail.kind].label} (${trail.kind})` },
      { key: '산', value: parent?.name ?? '—' },
      { key: 'sac_scale', value: trail.sacScale ? `${trail.sacScale} · ${sac?.code ?? ''}` : '미지정', isMono: true },
      { key: '길이', value: formatDistance(computePathLength(trail.points)), isMono: true },
      { key: '시작 지점', value: describeTrailEndPlace(trail.points[0], pois) },
      { key: '끝 지점', value: describeTrailEndPlace(trail.points.at(-1), pois) },
      { key: '꼭짓점', value: `${trail.points.length}`, isMono: true },
      { key: '연결 수', value: `${connectedCount}`, isMono: true },
    ],
    linkGroups,
    externalLabel: OSM_LABEL,
    externalUrl: `${OSM_BASE}/${trail.id}`,
  };
};

const toWaypointLink = (waypoint: SnappedWaypoint, index: number, context: ObjectContext): ObjectLink => ({
  ref: { type: ObjectType.WAYPOINT, id: String(index) },
  label: index === 0 ? `#1 출발` : index === context.waypoints.length - 1 ? `#${index + 1} 도착` : `#${index + 1} 경유`,
  detail: formatDistance(context.waypointDistances[index] ?? 0),
  point: waypoint.point,
});

const describeRoute = (context: ObjectContext): ObjectDescription | null => {
  const first = context.profile[0];

  if (!first || !context.stats) {
    return null;
  }

  const points = context.profile.map((sample) => sample.point);
  const routePois = listVisiblePois(context.network?.pois ?? [])
    .map((poi) => ({ poi, distance: computeDistanceToPath(poi.point, points) }))
    .filter((entry) => entry.distance <= ROUTE_POI_METERS)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, MAX_LINKS * 2)
    .map((entry) => toPoiLink(entry.poi, entry.distance));
  const linkGroups: ObjectLinkGroup[] = [
    { title: '경유점', links: context.waypoints.map((waypoint, index) => toWaypointLink(waypoint, index, context)) },
    { title: `경로 ${ROUTE_POI_METERS} m 이내 객체`, links: routePois },
    {
      title: `경로 ${ROUTE_PHOTO_METERS} m 이내 사진`,
      links: findNearestPhotoLinks(
        (photo) => computeDistanceToPath(photo.point, points),
        context.photos,
        ROUTE_PHOTO_METERS,
        MAX_LINKS * 2,
      ),
      emptyText: describePhotoEmptyText(context, `경로 ${ROUTE_PHOTO_METERS} m 이내에 사진이 없습니다.`),
    },
  ];

  if (context.mountain) {
    linkGroups.unshift({ title: '상위 산', links: [toMountainLink(context.mountain)] });
  }

  return {
    ref: { type: ObjectType.ROUTE, id: 'route' },
    title: context.routeName || '현재 경로',
    subtitle: context.mountain ? `${context.mountain.name} 경로` : '경로',
    point: first.point,
    properties: [
      { key: '거리', value: formatDistance(context.stats.distance), isMono: true },
      { key: '누적 상승', value: formatElevation(context.stats.ascent), isMono: true },
      { key: '누적 하강', value: formatElevation(context.stats.descent), isMono: true },
      { key: '최고 고도', value: formatElevation(context.stats.maxElevation), isMono: true },
      { key: '예상 시간', value: formatDuration(context.stats.durationSeconds), isMono: true },
      { key: '경유점', value: `${context.waypoints.length}`, isMono: true },
      { key: '표본', value: `${context.profile.length} @ ${SAMPLE_STEP_METERS} m`, isMono: true },
      { key: '최대 sac_scale', value: context.maxSacScale ?? '—', isMono: true },
    ],
    linkGroups,
    externalLabel: OSM_LABEL,
    externalUrl: toMapUrl(first.point),
  };
};

const describeWaypoint = (index: number, context: ObjectContext): ObjectDescription | null => {
  const waypoint = context.waypoints[index];

  if (!waypoint) {
    return null;
  }

  const distance = context.waypointDistances[index] ?? 0;
  const sample = context.profile[findSampleIndex(context.profile, distance)];
  const neighbours = [index - 1, index + 1]
    .map((neighbourIndex) => {
      const neighbour = context.waypoints[neighbourIndex];

      return neighbour ? toWaypointLink(neighbour, neighbourIndex, context) : null;
    })
    .filter((link): link is ObjectLink => link !== null);
  const linkGroups: ObjectLinkGroup[] = [
    { title: '이웃 경유점', links: neighbours },
    { title: '인근 객체', links: findNearestPoiLinks(waypoint.point, context.network?.pois ?? [], NEARBY_POI_METERS / 2) },
  ];

  if (context.stats) {
    linkGroups.unshift({
      title: '소속 경로',
      links: [
        {
          ref: { type: ObjectType.ROUTE, id: 'route' },
          label: context.routeName || '현재 경로',
          detail: formatDistance(context.stats.distance),
          point: context.profile[0]?.point ?? waypoint.point,
        },
      ],
    });
  }

  return {
    ref: { type: ObjectType.WAYPOINT, id: String(index) },
    title: `경유점 #${index + 1}`,
    subtitle: index === 0 ? '출발' : index === context.waypoints.length - 1 ? '도착' : '경유',
    point: waypoint.point,
    properties: [
      { key: '순번', value: `${index + 1} / ${context.waypoints.length}`, isMono: true },
      { key: '좌표', value: formatCoordinate(waypoint.point.lat, waypoint.point.lng), isMono: true },
      { key: '그래프 노드', value: waypoint.nodeId ? `node/${waypoint.nodeId}` : '— (고정 경로)', isMono: true },
      { key: '누적 거리', value: formatDistance(distance), isMono: true },
      { key: '고도 (DEM)', value: sample ? formatElevation(sample.elevation) : '—', isMono: true },
    ],
    linkGroups,
    externalLabel: OSM_LABEL,
    externalUrl: waypoint.nodeId ? `${OSM_BASE}/node/${waypoint.nodeId}` : toMapUrl(waypoint.point),
  };
};

const describePhoto = (photo: Photo, context: ObjectContext): ObjectDescription => {
  const linkGroups: ObjectLinkGroup[] = [
    { title: '가까운 등산로', links: findNearestTrailLinks(photo.point, context) },
    { title: '인근 객체', links: findNearestPoiLinks(photo.point, context.network?.pois ?? [], NEARBY_PHOTO_METERS) },
    {
      title: '인근 사진',
      links: findNearestPhotoLinks(
        (candidate) => computeDistance(photo.point, candidate.point),
        context.photos,
        NEARBY_PHOTO_METERS,
        NEARBY_PHOTO_LINKS,
        photo.id,
      ),
    },
  ];
  const properties: ObjectProperty[] = [
    { key: 'Commons ID', value: photo.id, isMono: true },
    { key: '촬영 위치', value: formatCoordinate(photo.point.lat, photo.point.lng), isMono: true },
  ];

  if (photo.takenAt) {
    properties.push({ key: '촬영 일시', value: photo.takenAt, isMono: true });
  }

  properties.push(
    { key: '원본 해상도', value: formatPhotoResolution(photo), isMono: true },
    { key: '저작자', value: formatPhotoAuthor(photo) },
    { key: '라이선스', value: formatPhotoLicense(photo) },
    {
      key: '정상까지',
      value: context.mountain ? formatDistance(computeDistance(photo.point, context.mountain.summit)) : '—',
      isMono: true,
    },
  );

  if (context.mountain) {
    linkGroups.unshift({ title: '상위 산', links: [toMountainLink(context.mountain)] });
  }

  return {
    ref: { type: ObjectType.PHOTO, id: photo.id },
    title: photo.title,
    subtitle: 'Wikimedia Commons 현장 사진',
    point: photo.point,
    properties,
    linkGroups,
    externalLabel: COMMONS_LABEL,
    externalUrl: photo.pageUrl,
    photo,
  };
};

/** 객체 참조를 인스펙터 표시용 속성·연결 객체로 해석한다 */
export const describeObject = (ref: ObjectRef, context: ObjectContext): ObjectDescription | null => {
  if (ref.type === ObjectType.MOUNTAIN) {
    return context.mountain && context.mountain.id === ref.id ? describeMountain(context.mountain, context) : null;
  }

  if (ref.type === ObjectType.ROUTE) {
    return describeRoute(context);
  }

  if (ref.type === ObjectType.WAYPOINT) {
    return describeWaypoint(Number(ref.id), context);
  }

  if (ref.type === ObjectType.TRAIL) {
    const trail = context.network?.trails.find((candidate) => candidate.id === ref.id);

    return trail ? describeTrail(trail, context) : null;
  }

  if (ref.type === ObjectType.PHOTO) {
    const photo = context.photos.find((candidate) => candidate.id === ref.id);

    return photo ? describePhoto(photo, context) : null;
  }

  // 현장 제보(F22)는 인스펙터가 제보 전용 화면(FieldReportObjectView)으로 보여 준다
  if (ref.type === ObjectType.FIELD_REPORT) {
    return null;
  }

  const poi = context.network?.pois.find((candidate) => candidate.id === ref.id);

  return poi ? describePoi(poi, context) : null;
};
