import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { FieldReport } from '@shared/report/FieldReport';
import type { FieldReportBounds } from '@shared/report/FieldReportBounds';
import {
  computeFieldReportQueryBounds,
  isPointInFieldReportBounds,
  toFieldReportBoundsKey,
} from '@shared/report/FieldReportBounds';
import {
  FIELD_REPORT_CREATED_MESSAGE,
  FIELD_REPORT_CREATE_FAILED_MESSAGE,
  FIELD_REPORT_DELETED_MESSAGE,
  FIELD_REPORT_DELETE_FAILED_MESSAGE,
  FIELD_REPORT_LOAD_FAILED_MESSAGE,
  FIELD_REPORT_OFFLINE_MESSAGE,
  describeFieldReportFailure,
} from '@shared/report/FieldReportMessage';
import {
  FIELD_REPORT_DRAFT_ERROR_MESSAGES,
  isValidReportPoint,
  normalizeReportElevation,
  validateFieldReportDraft,
} from '@shared/report/FieldReportRules';
import { getCloudClient } from '@renderer/cloud/CloudClient';
import { CLOUD_CONFIG_RESULT } from '@renderer/cloud/CloudEnv';
import { reportCloudError } from '@renderer/cloud/CloudErrorReporter';
import { CloudRequestError, describeCloudFailure } from '@renderer/cloud/CloudRequestError';
import { getActiveCloudSession, isActiveCloudSession } from '@renderer/cloud/CloudSession';
import { FieldReportRepository } from '@renderer/cloud/FieldReportRepository';
import { onGuestSignIn } from '@renderer/cloud/GuestSignIn';
import { FIELD_REPORT_LOGIN_REASON } from '@renderer/cloud/LoginReason';
import { createSupabaseGateway } from '@renderer/cloud/SupabaseGateway';
import { onUserDataReset } from '@renderer/cloud/UserDataReset';
import { FieldReportComposeStep } from '@renderer/model/FieldReportComposeStep';
import { LoadState } from '@renderer/model/LoadState';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { useAccountStore } from '@renderer/state/AccountStore';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';
import { elevationSampler } from './ElevationSampler';

/** 지도 이동이 멈춘 뒤 이만큼 기다렸다가 조회한다 (ms) */
export const FIELD_REPORT_DEBOUNCE_MS = 800;
/** 같은 경계 상자는 이 시간 안에 다시 조회하지 않는다 (ms) */
export const FIELD_REPORT_REFETCH_MS = 30_000;

/** 지도 화면 (경계·줌) */
export interface FieldReportViewport {
  bounds: FieldReportBounds;
  zoom: number;
}

export interface FieldReportServiceDependencies {
  /** 저장소 (서버 설정이 없으면 null — 기능을 쓰지 않는다) */
  getRepository: () => Promise<FieldReportRepository | null>;
  /** 제보 지점의 DEM 고도 (m). 모르면 null */
  sampleElevation?: (point: GeoPoint) => Promise<number | null>;
  isOnline?: () => boolean;
  now?: () => number;
}

export interface FieldReportService {
  /** 지도 이동이 멈췄을 때(moveend) 부른다 — 0.8초 디바운스 뒤 조회 */
  updateViewport: (viewport: FieldReportViewport) => void;
  /** 레이어를 끄거나 지도가 내려갈 때: 예약한 조회를 취소하고 진행 중인 응답을 버린다 */
  cancelViewport: () => void;
  /** 제보를 시작할 수 있는지 확인한다: 비로그인 → 로그인 창, 오프라인 → 안내. 시작할 수 있으면 true */
  requestReport: () => boolean;
  /** 위치 고르기 시작 (데스크탑 제보 모드·모바일 십자선) */
  startPicking: () => void;
  /** 위치를 정하고 작성 창을 연다 (고도는 뒤에서 샘플링) */
  pickLocation: (point: GeoPoint) => void;
  /** 작성 창에서 제보하기. 실패하면 초안을 유지하고 안내한다. 제보가 만들어졌으면 true */
  submitDraft: () => Promise<boolean>;
  /** 위치 고르기·작성 창 취소 */
  cancelCompose: () => void;
  /** 내 제보 지우기 (확인은 화면이 한다) */
  deleteReport: (id: string) => Promise<void>;
  /** 등록한 처리(로그아웃·로그인 알림)와 예약을 해제한다 */
  dispose: () => void;
}

const getStore = () => useFieldReportStore.getState();

const readNavigatorOnline = (): boolean => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

const sampleDemElevation = async (point: GeoPoint): Promise<number | null> => {
  const { values } = await elevationSampler.sampleElevationValues([point]);

  return values[0] ?? null;
};

/**
 * 현장 제보 흐름 (F22).
 * - 불러오기: 지도 이동이 멈춘 뒤 0.8초 디바운스로 현재 화면의 조회 상자(격자로 넓히고 5°로 자름)를 조회한다.
 *   같은 상자는 30초 안에 다시 조회하지 않고, 줌 9 미만이면 조회하지 않고 목록을 비운다. 늦게 온 응답(더 새 요청이 있음·계정이 바뀜)은 버린다.
 * - 쓰기: 로그인한 계정만 (비로그인 → 로그인 창 "제보하려면 로그인해 주세요."). 성공하면 목록 맨 앞에 넣고 토스트, 실패하면 초안 유지.
 * - 로그아웃·계정 전환(사용자 데이터 초기화): 내 제보 표시를 지우고 작성을 닫은 뒤 같은 화면을 다시 조회한다. 비로그인 → 로그인도 다시 조회한다.
 */
export const createFieldReportService = ({
  getRepository,
  sampleElevation = sampleDemElevation,
  isOnline = readNavigatorOnline,
  now = Date.now,
}: FieldReportServiceDependencies): FieldReportService => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastViewport: FieldReportViewport | null = null;
  /** 마지막으로 조회를 시작한 상자와 시각 (실패하면 지운다 — 다음 이동에서 다시 조회) */
  let lastQuery: { key: string; atMs: number } | null = null;
  let requestSeq = 0;
  /** 이번 연속 실패를 이미 알렸는지 (조회에 성공하면 다시 false) */
  let hasNotifiedLoadError = false;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const loadViewport = async (viewport: FieldReportViewport, isForced: boolean): Promise<void> => {
    const bounds = computeFieldReportQueryBounds(viewport.bounds, viewport.zoom);

    if (!bounds) {
      requestSeq += 1;
      lastQuery = null;
      getStore().setReports([], LoadState.IDLE);

      return;
    }

    const key = toFieldReportBoundsKey(bounds);
    const nowMs = now();

    if (!isForced && lastQuery !== null && lastQuery.key === key && nowMs - lastQuery.atMs < FIELD_REPORT_REFETCH_MS) {
      return;
    }

    requestSeq += 1;

    const seq = requestSeq;
    const session = getActiveCloudSession();
    const isCurrent = () => seq === requestSeq && getActiveCloudSession() === session;

    lastQuery = { key, atMs: nowMs };
    getStore().setLoadState(LoadState.LOADING);

    try {
      const repository = await getRepository();

      if (!repository) {
        if (isCurrent()) {
          getStore().setReports([], LoadState.IDLE);
        }

        return;
      }

      const reports = await repository.listInBounds(bounds);

      if (!isCurrent()) {
        return;
      }

      hasNotifiedLoadError = false;
      // 비로그인이면 서버 값과 관계없이 내 제보가 아니다 (로그아웃 직후 남은 토큰으로 조회된 경우)
      getStore().setReports(session ? reports : reports.map((report) => ({ ...report, isMine: false })), LoadState.READY);
    } catch (error) {
      if (!isCurrent()) {
        return;
      }

      lastQuery = null;
      getStore().setLoadState(LoadState.ERROR);

      // 실패가 이어지면 처음 한 번만 알린다 (지도를 움직일 때마다 토스트가 쌓이지 않게)
      if (reportCloudError(error) !== CloudErrorKind.AUTH_EXPIRED && !hasNotifiedLoadError) {
        hasNotifiedLoadError = true;
        showToast(describeCloudFailure(error, FIELD_REPORT_LOAD_FAILED_MESSAGE), ToastLevel.WARNING);
      }
    }
  };

  const schedule = (viewport: FieldReportViewport, isForced: boolean): void => {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      void loadViewport(viewport, isForced);
    }, FIELD_REPORT_DEBOUNCE_MS);
  };

  const updateViewport: FieldReportService['updateViewport'] = (viewport) => {
    lastViewport = viewport;
    schedule(viewport, false);
  };

  const cancelViewport: FieldReportService['cancelViewport'] = () => {
    clearTimer();
    requestSeq += 1;
    lastViewport = null;
    lastQuery = null;

    if (getStore().loadState === LoadState.LOADING) {
      getStore().setLoadState(LoadState.IDLE);
    }
  };

  /**
   * 쓰기(제보·삭제)가 끝나면 진행 중인 조회 응답을 버린다 — 쓰기 전에 보낸 조회가 늦게 와서 목록을 덮지 않게.
   * 버린 조회가 있었으면 같은 화면을 곧 다시 조회한다.
   */
  const invalidateInFlightLoad = (): void => {
    const wasLoading = getStore().loadState === LoadState.LOADING;

    requestSeq += 1;
    lastQuery = null;

    if (!wasLoading) {
      return;
    }

    getStore().setLoadState(LoadState.READY);

    if (lastViewport && timer === null) {
      schedule(lastViewport, true);
    }
  };

  /** 지금 화면의 조회 상자 안이면 새 제보를 목록에 넣는다 (상자 밖·줌 9 미만·레이어 꺼짐이면 다음 조회에서 받는다) */
  const addIfVisible = (report: FieldReport): void => {
    const bounds = lastViewport ? computeFieldReportQueryBounds(lastViewport.bounds, lastViewport.zoom) : null;

    if (bounds && isPointInFieldReportBounds(report.point, bounds)) {
      getStore().addReport(report);
    }
  };

  /** 계정이 바뀌었으니 같은 화면을 다시 조회한다 (진행 중인 응답은 버린다) */
  const reloadForAccount = (): void => {
    requestSeq += 1;
    lastQuery = null;

    if (lastViewport) {
      schedule(lastViewport, true);
    }
  };

  const unsubscribeReset = onUserDataReset(() => {
    const store = getStore();

    store.clearMine();
    store.closeCompose();
    reloadForAccount();
  });
  const unsubscribeGuestSignIn = onGuestSignIn(reloadForAccount);

  const requestReport: FieldReportService['requestReport'] = () => {
    if (!getActiveCloudSession()) {
      useAccountStore.getState().openLoginDialog(FIELD_REPORT_LOGIN_REASON);

      return false;
    }

    if (!isOnline()) {
      showToast(FIELD_REPORT_OFFLINE_MESSAGE, ToastLevel.WARNING);

      return false;
    }

    return true;
  };

  const startPicking: FieldReportService['startPicking'] = () => {
    if (requestReport()) {
      getStore().startPicking();
    }
  };

  const pickLocation: FieldReportService['pickLocation'] = (point) => {
    if (!isValidReportPoint(point)) {
      return;
    }

    const picked = { lng: point.lng, lat: point.lat };

    getStore().openEditing(picked);

    const applyElevation = async (): Promise<void> => {
      try {
        getStore().setDraftElevation(picked, normalizeReportElevation(await sampleElevation(picked)));
      } catch {
        // 고도는 선택 값 — 실패하면 고도 없이 보낸다
      }
    };

    void applyElevation();
  };

  const submitDraft: FieldReportService['submitDraft'] = async () => {
    const store = getStore();

    if (store.isSubmitting || store.step !== FieldReportComposeStep.EDITING) {
      return false;
    }

    const result = validateFieldReportDraft(store.draft);

    if (!result.ok) {
      store.setDraftError(FIELD_REPORT_DRAFT_ERROR_MESSAGES[result.error]);

      return false;
    }

    const session = getActiveCloudSession();

    if (!session) {
      useAccountStore.getState().openLoginDialog(FIELD_REPORT_LOGIN_REASON);

      return false;
    }

    if (!isOnline()) {
      store.setDraftError(FIELD_REPORT_OFFLINE_MESSAGE);

      return false;
    }

    store.setSubmitting(true);

    try {
      const repository = await getRepository();

      if (!repository) {
        throw new CloudRequestError(CloudErrorKind.UNKNOWN);
      }

      const report = await repository.createReport(result.draft);

      if (!isActiveCloudSession(session)) {
        return false;
      }

      invalidateInFlightLoad();
      addIfVisible(report);
      getStore().closeCompose();
      showToast(FIELD_REPORT_CREATED_MESSAGE, ToastLevel.SUCCESS);

      return true;
    } catch (error) {
      if (!isActiveCloudSession(session)) {
        return false;
      }

      const kind = reportCloudError(error);

      if (kind !== CloudErrorKind.AUTH_EXPIRED) {
        getStore().setDraftError(describeFieldReportFailure(kind, FIELD_REPORT_CREATE_FAILED_MESSAGE));
      }

      return false;
    } finally {
      if (isActiveCloudSession(session)) {
        getStore().setSubmitting(false);
      }
    }
  };

  const cancelCompose: FieldReportService['cancelCompose'] = () => {
    getStore().closeCompose();
  };

  const deleteReport: FieldReportService['deleteReport'] = async (id) => {
    const session = getActiveCloudSession();
    const store = getStore();
    const report = store.reports.find((candidate) => candidate.id === id);

    if (!session || !report?.isMine || store.deletingIds.includes(id)) {
      return;
    }

    store.setDeleting(id, true);

    try {
      const repository = await getRepository();

      if (!repository) {
        throw new CloudRequestError(CloudErrorKind.UNKNOWN);
      }

      await repository.deleteReport(id);

      if (!isActiveCloudSession(session)) {
        return;
      }

      invalidateInFlightLoad();
      getStore().removeReport(id);

      const selected = useSelectionStore.getState().selected;

      if (selected?.type === ObjectType.FIELD_REPORT && selected.id === id) {
        useSelectionStore.getState().select(null);
      }

      showToast(FIELD_REPORT_DELETED_MESSAGE, ToastLevel.SUCCESS);
    } catch (error) {
      if (!isActiveCloudSession(session)) {
        return;
      }

      const kind = reportCloudError(error);

      if (kind !== CloudErrorKind.AUTH_EXPIRED) {
        showToast(describeFieldReportFailure(kind, FIELD_REPORT_DELETE_FAILED_MESSAGE), ToastLevel.DANGER);
      }
    } finally {
      getStore().setDeleting(id, false);
    }
  };

  const dispose: FieldReportService['dispose'] = () => {
    clearTimer();
    requestSeq += 1;
    unsubscribeReset();
    unsubscribeGuestSignIn();
  };

  return {
    updateViewport,
    cancelViewport,
    requestReport,
    startPicking,
    pickLocation,
    submitDraft,
    cancelCompose,
    deleteReport,
    dispose,
  };
};

let repositoryPromise: Promise<FieldReportRepository> | null = null;

/**
 * 앱의 저장소: 계정과 같은 Supabase 클라이언트를 쓴다 — 로그인하지 않았으면 anon 키로, 로그인했으면 세션 토큰으로 부른다.
 * 서버 설정이 없으면 null (기능 전체를 숨긴다). 클라이언트 청크를 불러오지 못하면 다음 호출에서 다시 만든다
 */
const getAppRepository = async (): Promise<FieldReportRepository | null> => {
  if (!CLOUD_CONFIG_RESULT.ok) {
    return null;
  }

  repositoryPromise ??= getCloudClient().then((client) => new FieldReportRepository(createSupabaseGateway(client)));

  try {
    return await repositoryPromise;
  } catch (error) {
    repositoryPromise = null;
    throw error;
  }
};

/** 서버 설정이 있어 현장 제보를 쓸 수 있는지 (없으면 버튼·레이어 토글을 숨긴다) */
export const isFieldReportEnabled = (): boolean => CLOUD_CONFIG_RESULT.ok;

/** 데스크탑·웹·모바일이 함께 쓰는 현장 제보 서비스 */
export const fieldReportService: FieldReportService = createFieldReportService({ getRepository: getAppRepository });
