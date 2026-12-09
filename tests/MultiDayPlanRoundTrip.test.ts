import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HikingPace } from '@shared/model/HikingPace';
import { PackWeight } from '@shared/model/PackWeight';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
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
  { lng: 127.015, lat: 37.515, elevation: 250 },
];

const WAYPOINTS = PATH.map(({ lng, lat }) => ({ lng, lat }));

const SETTINGS: TimetableSettings = {
  pace: HikingPace.NORMAL,
  pack: PackWeight.HEAVY,
  restMinutesPerHour: 10,
  stayMinutes: [0, 20, 0, 0],
  overnights: [null, null, '06:30', null],
};

const createPlan = (overrides: Partial<RoutePlan> = {}): RoutePlan => ({
  ...createPlanFixture('plan-1'),
  waypoints: WAYPOINTS,
  path: PATH,
  ...overrides,
});

const prepareRoute = (): void => {
  useExploreStore.getState().setMountain(createMountainFixture('bukhan'));
  useRouteStore.setState({
    waypoints: WAYPOINTS.map((point) => ({ nodeId: null, point })),
    legs: [WAYPOINTS.slice(0, 2), WAYPOINTS.slice(1, 3), WAYPOINTS.slice(2)],
    path: PATH,
    analysisState: LoadState.READY,
  });
};

describe('계획 검증 — 숙박 선택 필드 (F30-A)', () => {
  it('숙박 배열을 경유점 수에 맞춰 정규화해 남긴다', () => {
    const plan = validateRoutePlan({
      ...createPlan(),
      timetable: { ...SETTINGS, overnights: ['05:00', '25:00', '06:30', '07:00', '08:00'] },
    });

    expect(plan.timetable?.overnights).toEqual([null, null, '06:30', null]);
  });

  it('옛 계획(숙박 필드 없음)은 모두 숙박 아님으로 읽는다', () => {
    const legacy = {
      pace: SETTINGS.pace,
      pack: SETTINGS.pack,
      restMinutesPerHour: SETTINGS.restMinutesPerHour,
      stayMinutes: SETTINGS.stayMinutes,
    };
    const plan = validateRoutePlan({ ...createPlan(), timetable: legacy });

    expect(plan.timetable?.overnights).toEqual([null, null, null, null]);
    expect(plan.timetable?.stayMinutes).toEqual([0, 20, 0, 0]);
  });

  it('검증기는 모르는 필드를 버리고 계획을 거부하지 않는다 (옛 버전 앱이 숙박 필드를 만나도 깨지지 않는 근거)', () => {
    const plan = validateRoutePlan({ ...createPlan(), timetable: { ...SETTINGS, futureField: { days: 3 } } });

    expect(plan.timetable).toEqual(SETTINGS);
    expect(plan.timetable).not.toHaveProperty('futureField');
  });

  it('기기 저장소 JSON 왕복에서 숙박이 남는다', () => {
    const stored = JSON.parse(
      JSON.stringify(validateRoutePlan({ ...createPlan(), timetable: SETTINGS })),
    ) as unknown;

    expect(readStoredPlan(stored)?.timetable).toEqual(SETTINGS);
  });
});

describe('계획 저장·불러오기 왕복 — 숙박 (F30-A)', () => {
  let fake: ReturnType<typeof createFakeGateway>;

  beforeEach(() => {
    fake = createFakeGateway();
    resetUserData();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
  });

  afterEach(() => {
    setActiveCloudSession(null);
  });

  it('저장한 숙박이 계획 JSON에 들어가고 다시 불러오면 그대로 돌아온다', async () => {
    prepareRoute();
    useRouteStore.getState().setTimetable(SETTINGS);

    await saveCurrentPlan();

    const row = fake.tables.get(CloudTable.PLANS)?.[0];

    expect((row?.data as RoutePlan | undefined)?.timetable?.overnights).toEqual([null, null, '06:30', null]);

    resetUserData();
    setActiveCloudSession(createCloudSession('user-1', fake.gateway));
    await refreshPlans();

    const [listed] = usePlanStore.getState().plans;

    await loadPlan(listed!);

    expect(useRouteStore.getState().timetable).toEqual(SETTINGS);
  });

  it('숙박 배열이 짧은 설정을 저장하면 경유점 수에 맞춘다', async () => {
    prepareRoute();
    useRouteStore.getState().setTimetable({ ...SETTINGS, overnights: [null, '06:00'] });

    await saveCurrentPlan();

    const row = fake.tables.get(CloudTable.PLANS)?.[0];

    expect((row?.data as RoutePlan | undefined)?.timetable?.overnights).toEqual([null, '06:00', null, null]);
  });
});
