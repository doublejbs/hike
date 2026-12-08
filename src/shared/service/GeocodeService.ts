import { parseNominatimBoundingBox } from '../domain/geo/NominatimBounds';
import type { GeocodeResult } from '../model/GeocodeResult';
import type { ClockPort } from '../port/ClockPort';
import type { HttpPort } from '../port/HttpPort';
import { isRecord } from '../util/TypeGuard';
import { NOMINATIM_URL } from './DataEndpoints';
import { SupersededRequestError } from './SupersededRequestError';

const MAX_QUERY_LENGTH = 100;
const RESULT_LIMIT = 8;

/** Nominatim 이용 정책: 초당 1회 이하 */
export const MIN_GEOCODE_INTERVAL_MS = 1100;
const FETCH_ERROR_MESSAGE = '지명 검색에 실패했습니다. 잠시 후 다시 시도해 주세요.';

const toResult = (item: unknown): GeocodeResult | null => {
  if (!isRecord(item)) {
    return null;
  }

  const lat = Number(item.lat);
  const lng = Number(item.lon);
  const label = typeof item.display_name === 'string' ? item.display_name : '';
  const ownName = typeof item.name === 'string' ? item.name.trim() : '';
  const name = ownName || label.split(',')[0]?.trim() || '';

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || name === '') {
    return null;
  }

  const result: GeocodeResult = {
    id: `${String(item.osm_type)}/${String(item.osm_id)}`,
    name,
    label,
    category: typeof item.type === 'string' ? item.type : '',
    point: { lng, lat },
  };
  const bounds = parseNominatimBoundingBox(item.boundingbox);

  return bounds ? { ...result, bounds } : result;
};

interface GeocodeServiceOptions {
  http: HttpPort;
  clock: ClockPort;
}

/**
 * Nominatim 지명 검색 (요청 간격 1.1초 이상).
 * 간격을 기다리는 요청은 최신 하나만 남긴다: 새 검색이 들어오면 앞서 기다리던 검색을 SupersededRequestError로 취소하므로
 * 빠르게 여러 번 검색해도 마지막 검색은 N×1.1초가 아니라 최대 1.1초만 기다린다.
 */
export class GeocodeService {
  private readonly http: HttpPort;

  private readonly clock: ClockPort;

  /** 마지막으로 실제 요청을 보낸 시각 */
  private lastRequestAt = Number.NEGATIVE_INFINITY;

  /** 간격을 기다리는 요청을 취소하는 함수 (기다리는 요청은 최대 하나) */
  private cancelWaiting: (() => void) | null = null;

  constructor({ http, clock }: GeocodeServiceOptions) {
    this.http = http;
    this.clock = clock;
  }

  /** query는 validateQuery로 검증된 문자열. 더 새로운 검색에 밀려 취소되면 SupersededRequestError */
  searchPlace = async (query: string): Promise<GeocodeResult[]> => {
    const trimmed = query.trim().slice(0, MAX_QUERY_LENGTH);

    if (trimmed === '') {
      return [];
    }

    await this.waitForSlot();

    const params = new URLSearchParams({
      format: 'jsonv2',
      q: trimmed,
      limit: String(RESULT_LIMIT),
      'accept-language': 'ko',
    });
    let json: unknown;

    try {
      json = await this.http.fetchJson(`${NOMINATIM_URL}?${params.toString()}`);
    } catch {
      throw new Error(FETCH_ERROR_MESSAGE);
    }

    if (!Array.isArray(json)) {
      throw new Error(FETCH_ERROR_MESSAGE);
    }

    return json.map(toResult).filter((result): result is GeocodeResult => result !== null);
  };

  /** 앞서 기다리던 요청을 취소하고, 마지막 요청 + 1.1초까지 기다린다. 그 사이 더 새로운 요청이 오면 취소된다 */
  private waitForSlot = async (): Promise<void> => {
    this.cancelWaiting?.();
    this.cancelWaiting = null;

    const waitMs = this.lastRequestAt + MIN_GEOCODE_INTERVAL_MS - this.clock.now();

    if (waitMs > 0) {
      let isCancelled = false;
      let cancel = (): void => undefined;
      const cancellation = new Promise<void>((resolve) => {
        cancel = () => {
          isCancelled = true;
          resolve();
        };
      });

      this.cancelWaiting = cancel;
      await Promise.race([this.clock.delay(waitMs), cancellation]);

      if (this.cancelWaiting === cancel) {
        this.cancelWaiting = null;
      }

      if (isCancelled) {
        throw new SupersededRequestError();
      }
    }

    this.lastRequestAt = this.clock.now();
  };
}
