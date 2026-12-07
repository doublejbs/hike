import type {
  EastWestTrailData,
  EastWestTrailSection,
} from '../../src/shared/domain/eastwesttrail/EastWestTrail';
import { EAST_WEST_TRAIL_VERSION } from '../../src/shared/domain/eastwesttrail/EastWestTrail';
import {
  computeDistance,
  computePathLength,
  DEG_TO_RAD,
  EARTH_RADIUS_METERS,
  locateAlongPath,
  projectOntoSegment,
} from '../../src/shared/domain/geo/GeoMath';
import { simplifyPath } from '../../src/shared/domain/geo/PathSimplifier';
import { MinHeap } from '../../src/shared/domain/route/MinHeap';
import type { GeoPoint } from '../../src/shared/model/GeoPoint';
import { EastWestTrailBoundaryMethod } from './EastWestTrailBoundaryMethod';
import { EAST_WEST_TRAIL_REFERENCE_DATE } from './EastWestTrailSections';
import type { EastWestTrailGroup, EastWestTrailSectionInfo } from './EastWestTrailSections';

/** 한 꼭짓점으로 합치는 점 사이 거리 (m) */
const MERGE_METERS = 2;
/** 연결 요소의 끝끼리 잇는 최대 거리 (m) */
const BRIDGE_METERS = 50;
/** 이보다 짧은 줄은 버린다 (m) */
const MIN_LINE_METERS = 5000;
/** 줄 길이와 묶음 공식 거리 합의 허용 차이 비율 */
const MAX_GROUP_LENGTH_RATIO = 0.25;
/** 이음점 스냅 허용 거리 상한 (m) */
const MAX_SNAP_METERS = 1500;
/** 이음점 스냅 허용 거리: 이웃한 두 구간 중 짧은 구간 공식 거리에 대한 비율 */
const SNAP_SECTION_RATIO = 0.15;
/** startAnchor를 쓰는 최대 거리 (m) */
const MAX_ANCHOR_METERS = 1000;
/** 구간 단순화 허용 오차 (m) */
const SIMPLIFY_TOLERANCE_METERS = 3;
/** 경고로 표시하는 공식 거리와의 차이 (%) */
const WARNING_DIFF_PERCENT = 20;

const COORDINATE_FACTOR = 1e6;
const LENGTH_KM_FACTOR = 10;
const PERCENT_FACTOR = 10;
const METERS_PER_KM = 1000;
const PERCENT = 100;
const METERS_PER_DEGREE = EARTH_RADIUS_METERS * DEG_TO_RAD;
/** 같은 위치로 보는 줄 위 거리 차이 (m) */
const SAME_POSITION_METERS = 1e-6;

/** 조각 점들을 합친 그래프. 꼭짓점 번호는 points의 인덱스 */
export interface SegmentGraph {
  points: GeoPoint[];
  /** 꼭짓점 → (이웃 꼭짓점 → 간선 길이 m) */
  edges: Array<Map<number, number>>;
  /** 조각의 양 끝 꼭짓점 */
  junctions: Set<number>;
}

/** 연결 요소에서 뽑은 서쪽 → 동쪽 줄 */
export interface TrailLine {
  points: GeoPoint[];
  /** 시작점에서 각 점까지 누적 거리 (m) */
  distances: number[];
  /** 이음점인 점의 인덱스 (오름차순) */
  junctionIndices: number[];
  lengthMeters: number;
}

export interface EastWestTrailReportRow {
  number: number;
  officialKm: number;
  measuredKm: number;
  /** (잰 거리 − 공식 거리) ÷ 공식 거리 (%, 소수 1자리) */
  diffPercent: number;
  /** 구간 시작 경계를 정한 방식 */
  boundaryMethod: EastWestTrailBoundaryMethod;
  /** 차이가 20%를 넘음 */
  isWarning: boolean;
}

export interface EastWestTrailBuildInput {
  /** GPX 조각별 점 목록 */
  segments: GeoPoint[][];
  sections: EastWestTrailSectionInfo[];
  groups: EastWestTrailGroup[];
  builtAt: string;
}

export interface EastWestTrailBuildResult {
  data: EastWestTrailData;
  /** 번호 순 */
  report: EastWestTrailReportRow[];
  warnings: string[];
}

/** 줄 위의 자르는 위치 */
interface LineCut {
  /** 줄 시작에서의 거리 (m) */
  distance: number;
  point: GeoPoint;
  method: EastWestTrailBoundaryMethod;
}

interface ShortestPathTree {
  distances: Float64Array;
  previous: Int32Array;
}

// ---------- 그래프 ----------

/** 2 m 격자 칸 키 */
const toCellKey = (latCell: number, lngCell: number): string => `${latCell}:${lngCell}`;

/**
 * 조각 점들을 그래프로 만든다: 2 m 안의 점은 먼저 생긴 꼭짓점 하나로 합치고, 조각 안의 이웃한 점을 간선으로 잇는다.
 * 길이 0 간선(같은 꼭짓점)은 버린다. 간선이 하나라도 생긴 조각의 양 끝을 이음점으로 기억한다
 */
export const buildSegmentGraph = (segments: GeoPoint[][]): SegmentGraph => {
  const cellDegrees = MERGE_METERS / METERS_PER_DEGREE;
  const cells = new Map<string, number[]>();
  const points: GeoPoint[] = [];
  const edges: Array<Map<number, number>> = [];
  const junctions = new Set<number>();

  const findOrAddNode = (point: GeoPoint): number => {
    const latCell = Math.floor(point.lat / cellDegrees);
    const lngCell = Math.floor(point.lng / cellDegrees);
    const lngReach = Math.ceil(1 / Math.max(Math.cos(point.lat * DEG_TO_RAD), 1e-6));
    let nearest = -1;
    let nearestMeters = MERGE_METERS;

    for (let dLat = -1; dLat <= 1; dLat += 1) {
      for (let dLng = -lngReach; dLng <= lngReach; dLng += 1) {
        for (const candidate of cells.get(toCellKey(latCell + dLat, lngCell + dLng)) ?? []) {
          const meters = computeDistance(point, points[candidate]!);

          if (meters <= nearestMeters) {
            nearestMeters = meters;
            nearest = candidate;
          }
        }
      }
    }

    if (nearest >= 0) {
      return nearest;
    }

    const id = points.length;
    const key = toCellKey(latCell, lngCell);

    points.push({ lng: point.lng, lat: point.lat });
    edges.push(new Map());
    const cell = cells.get(key);

    if (cell) {
      cell.push(id);
    } else {
      cells.set(key, [id]);
    }

    return id;
  };

  for (const segment of segments) {
    const nodeIds = segment.map(findOrAddNode);
    let hasEdge = false;

    for (let i = 1; i < nodeIds.length; i += 1) {
      const from = nodeIds[i - 1]!;
      const to = nodeIds[i]!;

      if (from === to) {
        continue;
      }

      const meters = computeDistance(points[from]!, points[to]!);

      if (meters <= 0) {
        continue;
      }

      edges[from]!.set(to, meters);
      edges[to]!.set(from, meters);
      hasEdge = true;
    }

    if (hasEdge) {
      junctions.add(nodeIds[0]!);
      junctions.add(nodeIds.at(-1)!);
    }
  }

  return { points, edges, junctions };
};

const findRoot = (parents: Int32Array, node: number): number => {
  let root = node;

  while (parents[root] !== root) {
    root = parents[root]!;
  }

  let current = node;

  while (parents[current] !== root) {
    const next = parents[current]!;

    parents[current] = root;
    current = next;
  }

  return root;
};

const createComponentParents = (graph: SegmentGraph): Int32Array => {
  const parents = Int32Array.from({ length: graph.points.length }, (_, index) => index);

  graph.edges.forEach((neighbours, node) => {
    for (const neighbour of neighbours.keys()) {
      parents[findRoot(parents, node)] = findRoot(parents, neighbour);
    }
  });

  return parents;
};

/** 서로 다른 연결 요소의 끝(차수 1)끼리 50 m 안이면 가까운 쌍부터 잇는다. 이은 끝은 더는 끝이 아니다 */
const bridgeComponentEnds = (graph: SegmentGraph): void => {
  const parents = createComponentParents(graph);
  const ends = graph.edges.flatMap((neighbours, node) => (neighbours.size === 1 ? [node] : []));
  const pairs: Array<{ a: number; b: number; meters: number }> = [];

  for (let i = 0; i < ends.length; i += 1) {
    for (let j = i + 1; j < ends.length; j += 1) {
      const a = ends[i]!;
      const b = ends[j]!;
      const meters = computeDistance(graph.points[a]!, graph.points[b]!);

      if (meters <= BRIDGE_METERS && meters > 0) {
        pairs.push({ a, b, meters });
      }
    }
  }

  pairs.sort((left, right) => left.meters - right.meters);

  for (const { a, b, meters } of pairs) {
    const rootA = findRoot(parents, a);
    const rootB = findRoot(parents, b);

    if (rootA === rootB || graph.edges[a]!.size !== 1 || graph.edges[b]!.size !== 1) {
      continue;
    }

    graph.edges[a]!.set(b, meters);
    graph.edges[b]!.set(a, meters);
    parents[rootA] = rootB;
  }
};

/** source에서 같은 연결 요소의 모든 꼭짓점까지 최단 거리 (Dijkstra) */
const findShortestPathTree = (graph: SegmentGraph, source: number): ShortestPathTree => {
  const distances = new Float64Array(graph.points.length).fill(Number.POSITIVE_INFINITY);
  const previous = new Int32Array(graph.points.length).fill(-1);
  const heap = new MinHeap<number>();

  distances[source] = 0;
  heap.push(source, 0);

  for (let entry = heap.pop(); entry; entry = heap.pop()) {
    const { value: node, priority } = entry;

    if (priority > distances[node]!) {
      continue;
    }

    for (const [neighbour, meters] of graph.edges[node]!) {
      const candidate = priority + meters;

      if (candidate < distances[neighbour]!) {
        distances[neighbour] = candidate;
        previous[neighbour] = node;
        heap.push(neighbour, candidate);
      }
    }
  }

  return { distances, previous };
};

const findFarthestNode = (members: number[], tree: ShortestPathTree): number => {
  let farthest = members[0]!;

  for (const node of members) {
    if (tree.distances[node]! > tree.distances[farthest]!) {
      farthest = node;
    }
  }

  return farthest;
};

const toTrailLine = (graph: SegmentGraph, nodeIds: number[]): TrailLine => {
  const points = nodeIds.map((node) => graph.points[node]!);
  const distances = [0];

  for (let i = 1; i < points.length; i += 1) {
    distances.push(distances[i - 1]! + computeDistance(points[i - 1]!, points[i]!));
  }

  return {
    points,
    distances,
    junctionIndices: nodeIds.flatMap((node, index) => (graph.junctions.has(node) ? [index] : [])),
    lengthMeters: distances.at(-1)!,
  };
};

/** 연결 요소 하나의 줄: 가장 서쪽 꼭짓점에서 가장 먼 A, A에서 가장 먼 B의 A–B 최단 경로를 서쪽 끝에서 시작하게 */
const extractComponentLine = (graph: SegmentGraph, members: number[]): TrailLine => {
  const westmost = members.reduce((best, node) =>
    graph.points[node]!.lng < graph.points[best]!.lng ? node : best,
  );
  const startNode = findFarthestNode(members, findShortestPathTree(graph, westmost));
  const tree = findShortestPathTree(graph, startNode);
  const endNode = findFarthestNode(members, tree);
  const nodeIds: number[] = [];

  for (let node = endNode; node >= 0; node = tree.previous[node]!) {
    nodeIds.push(node);
  }

  // nodeIds는 B → A 순서다. 경도가 작은 끝에서 시작하게 맞춘다
  if (graph.points[endNode]!.lng < graph.points[startNode]!.lng) {
    return toTrailLine(graph, nodeIds);
  }

  return toTrailLine(graph, nodeIds.reverse());
};

/** 조각들을 그래프로 잇고 연결 요소마다 줄을 하나씩 뽑는다 (간선 없는 요소는 뺀다). 시작 경도 순 */
export const extractTrailLines = (segments: GeoPoint[][]): TrailLine[] => {
  const graph = buildSegmentGraph(segments);

  bridgeComponentEnds(graph);

  const parents = createComponentParents(graph);
  const components = new Map<number, number[]>();

  graph.edges.forEach((neighbours, node) => {
    if (neighbours.size === 0) {
      return;
    }

    const root = findRoot(parents, node);
    const members = components.get(root);

    if (members) {
      members.push(node);
    } else {
      components.set(root, [node]);
    }
  });

  return [...components.values()]
    .map((members) => extractComponentLine(graph, members))
    .sort((a, b) => a.points[0]!.lng - b.points[0]!.lng);
};

// ---------- 구간 나누기 ----------

/** distance(m) 위치의 점 (꼭짓점이면 그 점, 아니면 선분 위 보간) */
const locateOnLine = (line: TrailLine, distance: number): GeoPoint => locateAlongPath(line.points, distance).point;

/** 줄 위에서 point에 가장 가까운 위치 (국지 평면 근사로 수선의 발을 찾는다) */
const projectOntoLine = (line: TrailLine, point: GeoPoint): { distance: number; meters: number } => {
  let best = { distance: 0, meters: Number.POSITIVE_INFINITY };

  for (let i = 1; i < line.points.length; i += 1) {
    const { t, foot } = projectOntoSegment(point, line.points[i - 1]!, line.points[i]!);
    const meters = computeDistance(point, foot);

    if (meters < best.meters) {
      const span = line.distances[i]! - line.distances[i - 1]!;

      best = { distance: line.distances[i - 1]! + span * t, meters };
    }
  }

  return best;
};

/** 목표 위치에서 허용 거리 안에 있는 가장 가까운 이음점 인덱스 (경계 순서를 지키려고 previousDistance 뒤만 본다) */
const findNearestJunction = (
  line: TrailLine,
  target: number,
  toleranceMeters: number,
  previousDistance: number,
): number | undefined => {
  let nearest: number | undefined;
  let nearestGap = toleranceMeters;

  for (const index of line.junctionIndices) {
    const distance = line.distances[index]!;
    const gap = Math.abs(distance - target);

    if (
      distance > previousDistance + SAME_POSITION_METERS &&
      distance < line.lengthMeters - SAME_POSITION_METERS &&
      gap <= nearestGap
    ) {
      nearest = index;
      nearestGap = gap;
    }
  }

  return nearest;
};

const sumOfficialKm = (sections: EastWestTrailSectionInfo[]): number =>
  sections.reduce((sum, section) => sum + section.officialKm, 0);

/** 구간 k(앞)와 k+1(뒤) 사이 경계를 정한다 */
const resolveBoundary = (
  line: TrailLine,
  sections: EastWestTrailSectionInfo[],
  boundaryIndex: number,
  previousDistance: number,
  warnings: string[],
): LineCut => {
  const before = sections[boundaryIndex]!;
  const after = sections[boundaryIndex + 1]!;
  const { startAnchor } = after;

  if (startAnchor) {
    const projected = projectOntoLine(line, startAnchor);

    if (
      projected.meters <= MAX_ANCHOR_METERS &&
      projected.distance > previousDistance + SAME_POSITION_METERS
    ) {
      return {
        distance: projected.distance,
        point: locateOnLine(line, projected.distance),
        method: EastWestTrailBoundaryMethod.ANCHOR,
      };
    }

    warnings.push(
      `${after.number}구간 startAnchor가 줄에서 ${Math.round(projected.meters)} m 떨어져 있거나 앞 경계보다 앞이라 쓰지 않았습니다.`,
    );
  }

  const ratio = sumOfficialKm(sections.slice(0, boundaryIndex + 1)) / sumOfficialKm(sections);
  const target = line.lengthMeters * ratio;
  const tolerance = Math.min(
    MAX_SNAP_METERS,
    SNAP_SECTION_RATIO * Math.min(before.officialKm, after.officialKm) * METERS_PER_KM,
  );
  const junction = findNearestJunction(line, target, tolerance, previousDistance);

  if (junction !== undefined) {
    return {
      distance: line.distances[junction]!,
      point: line.points[junction]!,
      method: EastWestTrailBoundaryMethod.JUNCTION,
    };
  }

  if (target <= previousDistance + SAME_POSITION_METERS) {
    throw new Error(`${before.number}·${after.number}구간 경계를 앞 경계 뒤에 둘 수 없습니다.`);
  }

  return { distance: target, point: locateOnLine(line, target), method: EastWestTrailBoundaryMethod.RATIO };
};

/** 두 위치 사이의 줄 조각 (양 끝은 자르는 점, 사이는 원래 꼭짓점) */
const sliceLine = (line: TrailLine, start: LineCut, end: LineCut): GeoPoint[] => {
  const inner = line.points.filter(
    (_, index) =>
      line.distances[index]! > start.distance + SAME_POSITION_METERS &&
      line.distances[index]! < end.distance - SAME_POSITION_METERS,
  );

  return [start.point, ...inner, end.point];
};

const roundCoordinate = (value: number): number => Math.round(value * COORDINATE_FACTOR) / COORDINATE_FACTOR;

const roundToTenth = (value: number): number => Math.round(value * LENGTH_KM_FACTOR) / LENGTH_KM_FACTOR;

const toSection = (info: EastWestTrailSectionInfo, path: GeoPoint[]): EastWestTrailSection => ({
  number: info.number,
  via: [...info.via],
  officialKm: info.officialKm,
  regions: [...info.regions],
  lengthKm: roundToTenth(computePathLength(path) / METERS_PER_KM),
  path: simplifyPath(path, SIMPLIFY_TOLERANCE_METERS).map((point): [number, number] => [
    roundCoordinate(point.lng),
    roundCoordinate(point.lat),
  ]),
});

const toReportRow = (
  section: EastWestTrailSection,
  method: EastWestTrailBoundaryMethod,
): EastWestTrailReportRow => {
  const diffPercent =
    Math.round(((section.lengthKm - section.officialKm) / section.officialKm) * PERCENT * PERCENT_FACTOR) /
    PERCENT_FACTOR;

  return {
    number: section.number,
    officialKm: section.officialKm,
    measuredKm: section.lengthKm,
    diffPercent,
    boundaryMethod: method,
    isWarning: Math.abs(diffPercent) > WARNING_DIFF_PERCENT,
  };
};

/** 묶음 하나의 줄을 구간들로 나눈다 */
const splitGroupLine = (
  line: TrailLine,
  sections: EastWestTrailSectionInfo[],
  warnings: string[],
): Array<{ section: EastWestTrailSection; method: EastWestTrailBoundaryMethod }> => {
  const cuts: LineCut[] = [
    { distance: 0, point: line.points[0]!, method: EastWestTrailBoundaryMethod.LINE_END },
  ];

  for (let k = 0; k < sections.length - 1; k += 1) {
    cuts.push(resolveBoundary(line, sections, k, cuts.at(-1)!.distance, warnings));
  }

  const end: LineCut = {
    distance: line.lengthMeters,
    point: line.points.at(-1)!,
    method: EastWestTrailBoundaryMethod.LINE_END,
  };

  return sections.map((info, index) => {
    const start = cuts[index]!;
    const stop = cuts[index + 1] ?? end;

    return { section: toSection(info, sliceLine(line, start, stop)), method: start.method };
  });
};

const pickGroupSections = (
  sections: EastWestTrailSectionInfo[],
  group: EastWestTrailGroup,
): EastWestTrailSectionInfo[] =>
  sections
    .filter((section) => section.number >= group.firstNumber && section.number <= group.lastNumber)
    .sort((a, b) => a.number - b.number);

const formatKm = (meters: number): string => (meters / METERS_PER_KM).toFixed(1);

/**
 * GPX 조각에서 동서트레일 구간 데이터를 만든다 (F19 생성 2–8단계).
 * 줄 수가 묶음 수와 다르거나 줄 길이가 묶음 공식 거리 합과 25% 넘게 다르면 실패한다
 */
export const buildEastWestTrail = ({
  segments,
  sections,
  groups,
  builtAt,
}: EastWestTrailBuildInput): EastWestTrailBuildResult => {
  const warnings: string[] = [];
  const lines = extractTrailLines(segments).filter((line) => {
    if (line.lengthMeters >= MIN_LINE_METERS) {
      return true;
    }

    const start = line.points[0]!;

    warnings.push(
      `5 km보다 짧은 줄을 버렸습니다: ${formatKm(line.lengthMeters)} km (시작 ${start.lat.toFixed(5)}, ${start.lng.toFixed(5)})`,
    );

    return false;
  });
  const orderedGroups = [...groups].sort((a, b) => a.firstNumber - b.firstNumber);

  if (lines.length !== orderedGroups.length) {
    throw new Error(
      `줄 수(${lines.length})가 구간 묶음 수(${orderedGroups.length})와 다릅니다. 줄 길이: ${lines.map((line) => `${formatKm(line.lengthMeters)} km`).join(', ')}`,
    );
  }

  const built: Array<{ section: EastWestTrailSection; method: EastWestTrailBoundaryMethod }> = [];

  orderedGroups.forEach((group, index) => {
    const line = lines[index]!;
    const groupSections = pickGroupSections(sections, group);

    if (groupSections.length === 0) {
      throw new Error(`${group.firstNumber}–${group.lastNumber}구간 묶음에 구간 정보가 없습니다.`);
    }

    const officialMeters = sumOfficialKm(groupSections) * METERS_PER_KM;

    if (Math.abs(line.lengthMeters - officialMeters) > officialMeters * MAX_GROUP_LENGTH_RATIO) {
      throw new Error(
        `${group.firstNumber}–${group.lastNumber}구간 묶음의 줄 길이 ${formatKm(line.lengthMeters)} km가 공식 거리 합 ${formatKm(officialMeters)} km와 25% 넘게 다릅니다.`,
      );
    }

    built.push(...splitGroupLine(line, groupSections, warnings));
  });

  built.sort((a, b) => a.section.number - b.section.number);

  const report = built.map(({ section, method }) => toReportRow(section, method));

  for (const row of report) {
    if (row.isWarning) {
      warnings.push(
        `${row.number}구간 잰 거리 ${row.measuredKm} km가 공식 거리 ${row.officialKm} km와 ${row.diffPercent}% 다릅니다.`,
      );
    }
  }

  return {
    data: {
      version: EAST_WEST_TRAIL_VERSION,
      builtAt,
      referenceDate: EAST_WEST_TRAIL_REFERENCE_DATE,
      sections: built.map(({ section }) => section),
    },
    report,
    warnings,
  };
};

/** 한 구간 한 줄로 쓴 JSON (diff 가독성) */
export const formatEastWestTrailJson = ({ sections, ...header }: EastWestTrailData): string => {
  const head = JSON.stringify(header).slice(0, -1);
  const body = sections.map((section) => JSON.stringify(section)).join(',\n');

  return sections.length === 0 ? `${head},"sections":[]}\n` : `${head},"sections":[\n${body}\n]}\n`;
};

const BOUNDARY_METHOD_LABEL: Record<EastWestTrailBoundaryMethod, string> = {
  [EastWestTrailBoundaryMethod.LINE_END]: '줄 끝',
  [EastWestTrailBoundaryMethod.JUNCTION]: '이음점',
  [EastWestTrailBoundaryMethod.RATIO]: '비율',
  [EastWestTrailBoundaryMethod.ANCHOR]: '앵커',
};

/** 보고 표 (머리 + 구간마다 한 줄) */
export const formatEastWestTrailReport = (report: EastWestTrailReportRow[]): string[] => {
  const header = '구간  공식 km  잰 km   차이(%)  시작 경계';
  const rows = report.map((row) => {
    const diff = `${row.diffPercent > 0 ? '+' : ''}${row.diffPercent.toFixed(1)}`;

    return [
      String(row.number).padStart(4),
      row.officialKm.toFixed(1).padStart(8),
      row.measuredKm.toFixed(1).padStart(7),
      diff.padStart(8),
      `  ${BOUNDARY_METHOD_LABEL[row.boundaryMethod]}${row.isWarning ? '  ⚠ 20% 초과' : ''}`,
    ].join(' ');
  });

  return [header, ...rows];
};
