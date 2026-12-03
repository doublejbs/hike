import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { decodeSettings, encodeSettings } from '@shared/cloud/SettingsCodec';
import { BaseMapId } from '@renderer/model/BaseMapId';
import { LayerId } from '@renderer/model/LayerId';
import { ToastLevel } from '@renderer/model/ToastLevel';
import type { LayerSettings } from '@renderer/state/LayerStore';
import { getDefaultLayerSettings, useLayerStore } from '@renderer/state/LayerStore';
import { showToast } from '@renderer/state/ToastStore';
import { reportCloudError } from './CloudErrorReporter';
import { describeCloudFailure } from './CloudRequestError';
import type { CloudSettingsRepository } from './CloudSettingsRepository';

/** 레이어 설정 변경을 모아 저장하는 지연 (ms) */
export const SETTINGS_SAVE_DEBOUNCE_MS = 1500;

const LAYER_IDS = Object.values(LayerId);
const BASE_MAP_IDS = Object.values(BaseMapId);
const SAVE_FAILED_MESSAGE =
  '레이어 설정을 계정에 저장하지 못했습니다. 이 화면에서는 바뀐 설정이 그대로 적용됩니다.';
const LOAD_FAILED_MESSAGE = '계정의 레이어 설정을 불러오지 못해 기본값으로 시작합니다.';

export interface SettingsSync {
  /** 서버 설정을 불러와 적용하고, 그 뒤부터 변경을 저장한다 */
  start: () => Promise<void>;
  /** 대기 중인 저장을 취소하고 구독을 끊는다 (로그아웃·계정 전환) */
  stop: () => void;
}

interface SettingsSyncOptions {
  repository: CloudSettingsRepository;
  debounceMs?: number;
}

const readLayerSettings = (): LayerSettings => {
  const { visibility, exaggeration, baseMap } = useLayerStore.getState();

  return { visibility, exaggeration, baseMap };
};

const toSettingsKey = (settings: LayerSettings): string => JSON.stringify(encodeSettings(settings));

/**
 * LayerStore(레이어 표시·지형 과장·배경 지도) ↔ user_settings 동기화. 계정 세션 하나에 하나를 만든다.
 * - 불러오기가 끝나기 전에는 저장하지 않는다(서버 값이 기본값으로 덮이지 않게).
 * - 불러오는 동안 사용자가 바꾼 값이 있으면 서버 값으로 덮지 않고, 불러오기 뒤 그 값을 저장한다.
 * - 서버 값을 적용하는 동안의 변경과, 마지막으로 저장(또는 적용)한 값과 같은 상태는 저장하지 않는다.
 * - 저장 실패 토스트는 세션당 한 번만 띄운다.
 */
export const createSettingsSync = ({
  repository,
  debounceMs = SETTINGS_SAVE_DEBOUNCE_MS,
}: SettingsSyncOptions): SettingsSync => {
  let isStopped = false;
  let isLoaded = false;
  let isApplying = false;
  let isDirtyDuringLoad = false;
  let hasShownSaveError = false;
  let lastSyncedKey: string | null = null;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let unsubscribe: (() => void) | null = null;

  const cancelSave = (): void => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  };

  const save = async (): Promise<void> => {
    saveTimer = null;

    const settings = readLayerSettings();
    const key = toSettingsKey(settings);

    if (isStopped || key === lastSyncedKey) {
      return;
    }

    try {
      await repository.save(encodeSettings(settings));

      if (!isStopped) {
        lastSyncedKey = key;
      }
    } catch (error) {
      if (isStopped) {
        return;
      }

      const kind = reportCloudError(error);

      if (kind !== CloudErrorKind.AUTH_EXPIRED && !hasShownSaveError) {
        hasShownSaveError = true;
        showToast(describeCloudFailure(error, SAVE_FAILED_MESSAGE), ToastLevel.WARNING);
      }
    }
  };

  const scheduleSave = (): void => {
    cancelSave();
    saveTimer = setTimeout(() => {
      void save();
    }, debounceMs);
  };

  const handleLayerChange = (): void => {
    if (isStopped || isApplying) {
      return;
    }

    if (!isLoaded) {
      isDirtyDuringLoad = true;

      return;
    }

    scheduleSave();
  };

  const applyServerSettings = (raw: unknown): void => {
    if (raw === null) {
      lastSyncedKey = toSettingsKey(readLayerSettings());

      return;
    }

    isApplying = true;

    try {
      useLayerStore
        .getState()
        .applySettings(decodeSettings(raw, LAYER_IDS, getDefaultLayerSettings(), BASE_MAP_IDS));
    } finally {
      isApplying = false;
    }

    lastSyncedKey = toSettingsKey(readLayerSettings());
  };

  const finishLoad = (): void => {
    isLoaded = true;

    if (isDirtyDuringLoad) {
      scheduleSave();
    }
  };

  const start = async (): Promise<void> => {
    if (unsubscribe || isStopped) {
      return;
    }

    unsubscribe = useLayerStore.subscribe((state, previous) => {
      if (
        state.visibility !== previous.visibility ||
        state.exaggeration !== previous.exaggeration ||
        state.baseMap !== previous.baseMap
      ) {
        handleLayerChange();
      }
    });

    try {
      const raw = await repository.load();

      if (isStopped) {
        return;
      }

      if (!isDirtyDuringLoad) {
        applyServerSettings(raw);
      }
    } catch (error) {
      if (isStopped) {
        return;
      }

      if (reportCloudError(error) !== CloudErrorKind.AUTH_EXPIRED) {
        showToast(describeCloudFailure(error, LOAD_FAILED_MESSAGE), ToastLevel.WARNING);
      }
    }

    finishLoad();
  };

  const stop = (): void => {
    isStopped = true;
    cancelSave();
    unsubscribe?.();
    unsubscribe = null;
  };

  return { start, stop };
};
