import type { BuildingQueryResult } from '../model/BuildingQueryResult';
import type { GeocodeResult } from '../model/GeocodeResult';
import type { Photo } from '../model/Photo';
import type { RoutePlan } from '../model/RoutePlan';
import type { TrailNetwork } from '../model/TrailNetwork';
import type { WeatherForecast } from '../model/WeatherForecast';
import type { CachePort } from '../port/CachePort';
import type { ClockPort } from '../port/ClockPort';
import type { HttpPort } from '../port/HttpPort';
import type { PlanRepository } from '../port/PlanRepository';
import { SYSTEM_CLOCK } from '../port/SystemClock';
import {
  validateBoundingBox,
  validateBuildingPath,
  validateGeoPoint,
  validateOptionalElevation,
  validatePlanId,
  validateQuery,
  validateRoutePlan,
} from '../validation/InputValidator';
import { BuildingService } from './BuildingService';
import { GeocodeService } from './GeocodeService';
import { OverpassClient, OverpassService } from './OverpassService';
import { PhotoService } from './PhotoService';
import { PlanLibraryService } from './PlanLibraryService';
import { WeatherService } from './WeatherService';

export interface HikeDataPorts {
  http: HttpPort;
  cache: CachePort;
  plans: PlanRepository;
  /** Overpass 미러 (시차 헤징 순서) */
  overpassEndpoints: string[];
  clock?: ClockPort;
  /** Overpass 헤징 간격 (테스트용). 기본 15초 */
  overpassStaggerMs?: number;
}

/**
 * 플랫폼 공용 데이터 API. 인자는 신뢰하지 않는 값(IPC·window.hike 호출자)으로 받아 모두 InputValidator로 검증한다.
 * 데스크탑 IpcRegistry와 웹 WebHikeApi가 같은 인스턴스 구성을 쓴다.
 */
export interface HikeDataGateway {
  fetchTrailNetwork: (bounds: unknown) => Promise<TrailNetwork>;
  fetchWeather: (point: unknown, elevation?: unknown) => Promise<WeatherForecast>;
  searchPlace: (query: unknown) => Promise<GeocodeResult[]>;
  fetchPhotos: (bounds: unknown) => Promise<Photo[]>;
  fetchBuildings: (path: unknown) => Promise<BuildingQueryResult>;
  listPlans: () => Promise<RoutePlan[]>;
  savePlan: (plan: unknown) => Promise<RoutePlan>;
  deletePlan: (planId: unknown) => Promise<void>;
}

export const createHikeDataGateway = (ports: HikeDataPorts): HikeDataGateway => {
  const clock = ports.clock ?? SYSTEM_CLOCK;
  const overpass = new OverpassClient({
    http: ports.http,
    endpoints: ports.overpassEndpoints,
    staggerMs: ports.overpassStaggerMs,
  });
  const overpassService = new OverpassService({ overpass, cache: ports.cache, clock });
  const buildingService = new BuildingService({ overpass, cache: ports.cache });
  const weatherService = new WeatherService({ http: ports.http, cache: ports.cache, clock });
  const geocodeService = new GeocodeService({ http: ports.http, clock });
  const photoService = new PhotoService({ http: ports.http, cache: ports.cache, clock });
  const planLibrary = new PlanLibraryService({ repository: ports.plans, clock });

  return {
    fetchTrailNetwork: async (bounds) => overpassService.fetchTrailNetwork(validateBoundingBox(bounds)),
    fetchWeather: async (point, elevation) =>
      weatherService.fetchWeather(validateGeoPoint(point), validateOptionalElevation(elevation)),
    searchPlace: async (query) => geocodeService.searchPlace(validateQuery(query)),
    fetchPhotos: async (bounds) => photoService.fetchPhotos(validateBoundingBox(bounds)),
    fetchBuildings: async (path) => buildingService.fetchBuildings(validateBuildingPath(path)),
    listPlans: async () => planLibrary.list(),
    savePlan: async (plan) => planLibrary.save(validateRoutePlan(plan)),
    deletePlan: async (planId) => planLibrary.remove(validatePlanId(planId)),
  };
};
