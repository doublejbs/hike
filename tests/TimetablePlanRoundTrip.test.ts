import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HikingPace } from '@shared/model/HikingPace';
import { PackWeight } from '@shared/model/PackWeight';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import { createDefaultTimetableSettings } from '@shared/domain/route/TimetableSettingsRules';
import { readStoredPlan } from '@shared/service/PlanLibraryService';
import { validateRoutePlan } from '@shared/validation/InputValidator';
import { createCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import { loadPlan, refreshPlans, saveCurrentPlan } from '@renderer/service/PlanService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { createFakeGateway, createMountainFixture, createPlanFixture } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/map/CameraMoves', () => ({ fitToPath: vi.fn() }));
vi.mock('@renderer/service/MountainService', () => ({ selectMountain: vi.fn(async () => undefined) }));
vi.mock('@renderer/service/RouteService', () => ({
  analyzeRoute: vi.fn(async () => undefined),
  reattachWaypointsToGraph: vi.fn(),
}));

const PATH = [
  { lng: 127, lat: 37.5, elevation: 100 },
  { lng: 127.005, lat: 37.505, elevation: 150 },
  { lng: 127.01, lat: 37.51, elevation: 200 },
];

const WAYPOINTS = PATH.map(({ lng, lat }) => ({ lng, lat }));

const SETTINGS: TimetableSettings = {
  pace: HikingPace.SLOW,
  pack: PackWeight.MEDIUM,
  restMinutesPerHour: 15,
  stayMinutes: [0, 40, 0],
  overnights: [null, null, null],
};

/** 세 경유점 경로를 그린 상태 (저장 가능) */
const prepareRoute = (): void => {
  useExploreStore.getState().setMountain(createMountainFixture('bukhan'));
  useRouteStore.setState({
    waypoints: WAYPOINTS.map((point) => ({ nodeId: null, point })),
    legs: [WAYPOINTS.slice(0, 2), WAYPOINTS.slice(1)],
    path: PATH,
    analysisState: LoadState.READY,
  });
};

const createPlan = (overrides: Partial<RoutePlan> = {}): RoutePlan => ({
  ...createPlanFixture('plan-1'),
  waypoints: WAYPOINTS,
  path: PATH,
  ...overrides,
});

describe('계획 검증 — 시간표 설정 선택 필드 (F27-A)', () => {
  it('설정이 있으면 경유점 수에 맞춰 정규화해 남긴다', () => {
    const plan = validateRoutePlan({
      ...createPlan(),
      timetable: { pace: 'WALK', pack: PackWeight.HEAVY, restMinutesPerHour: 99, stayMinutes: [0, 40, 0, 5] },
    });

    expect(plan.timetable).toEqual({
      pace: HikingPace.NORMAL,
      pack: PackWeight.HEAVY,
      restMinutesPerHour: 10,
      stayMinutes: [0, 40, 0],
      overnights: [null, null, null],
    });
  });

  it('옛 계획(필드 없음)은 그대로 통과하고 필드를 만들지 않는다', () => {
    const plan = validateRoutePlan(createPlan());

    expect(plan).not.toHaveProperty('timetable');
    expect(plan.waypoints).toEqual(WAYPOINTS);
  });

  it('설정이 깨져 있어도 계획 전체를 거부하지 않고 기본값으로 읽는다', () => {
    for (const timetable of [null, 'x', 3, []]) {
      expect(validateRoutePlan({ ...createPlan(), timetable }).timetable).toEqual(
        createDefaultTimetableSettings(3),
      );
    }
  });

  it('기기 저장소(데스크탑 파일·웹 IndexedDB) JSON 왕복에서 설정이 남는다', () => {
    const stored = JSON.parse(
      JSON.stringify(validateRoutePlan({ ...createPlan(), timetable: SETTINGS })),
    ) as unknown;

    expect(readStoredPlan(stored)?.timetable).toEqual(SETTINGS);
  });
});

describe('계획 저장·불러오기 왕복 — 계정(서버) 저장 (F27-A)', () => {
  let fake: ReturnType<typeof createFakeGateway>;

  beforeEach(() => {
    fake = createFakeGateway();
    resetUserData();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
  });

  afterEach(() => {
    setActiveCloudSession(null);
  });

  it('저장하면 계획 JSON에 설정이 들어가고, 목록을 다시 읽어 불러오면 그대로 돌아온다', async () => {
    prepareRoute();
    useRouteStore.getState().setTimetable(SETTINGS);

    await saveCurrentPlan();

    const row = fake.tables.get(CloudTable.PLANS)?.[0];

    expect((row?.data as RoutePlan | undefined)?.timetable).toEqual(SETTINGS);

    resetUserData();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
    await refreshPlans();

    const [listed] = usePlanStore.getState().plans;

    expect(listed?.timetable).toEqual(SETTINGS);
    expect(useRouteStore.getState().timetable).toEqual(createDefaultTimetableSettings(0));

    await loadPlan(listed!);

    expect(useRouteStore.getState().timetable).toEqual(SETTINGS);
  });

  it('저장할 때 머묾 배열을 경유점 수에 맞춘다', async () => {
    prepareRoute();
    useRouteStore.getState().setTimetable({ ...SETTINGS, stayMinutes: [0, 40] });

    await saveCurrentPlan();

    const row = fake.tables.get(CloudTable.PLANS)?.[0];

    expect((row?.data as RoutePlan | undefined)?.timetable?.stayMinutes).toEqual([0, 40, 0]);
  });

  it('옛 계획(필드 없음)을 불러오면 경유점 수에 맞춘 기본값을 쓴다', async () => {
    useRouteStore.getState().setTimetable(SETTINGS);

    await loadPlan(createPlan());

    expect(useRouteStore.getState().waypoints).toHaveLength(3);
    expect(useRouteStore.getState().timetable).toEqual(createDefaultTimetableSettings(3));
  });

  it('불러온 계획의 머묾 배열이 경유점 수와 다르면 맞춘다', async () => {
    await loadPlan(createPlan({ timetable: { ...SETTINGS, stayMinutes: [0, 40, 0, 15, 15] } }));

    expect(useRouteStore.getState().timetable.stayMinutes).toEqual([0, 40, 0]);
  });
});
