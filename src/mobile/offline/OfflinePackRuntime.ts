import { addProtocol } from 'maplibre-gl';
import { signOutAccount } from '@renderer/cloud/AccountService';
import { onUserDataReset } from '@renderer/cloud/UserDataReset';
import { createOfflinePackStorageAdapter } from '@mobile/OfflinePackStorageAdapter';
import { getDeviceStorage } from '@mobile/util/DeviceStorage';
import type { OwnerStorage } from '@mobile/util/OfflinePackOwnerStorage';
import { OFFLINE_PACK_PROTOCOL, createOfflinePackProtocolHandler } from './OfflinePackProtocol';
import type { OfflinePackService } from './OfflinePackService';
import { createOfflinePackService } from './OfflinePackService';

let service: OfflinePackService | null = null;
let isStarted = false;

/** 지금 온라인인지 (WebView의 navigator.onLine — 모르면 온라인으로 본다) */
const readIsOnline = (): boolean => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

/** removeItem까지 있는 기기 저장소 (localStorage) */
const getOwnerStorage = (): OwnerStorage | null => {
  const storage = getDeviceStorage();

  return storage !== null && 'removeItem' in storage ? (storage as OwnerStorage) : null;
};

/** 앱에 하나뿐인 오프라인 팩 서비스 (Capacitor 파일 시스템·window.fetch·navigator.onLine) */
export const getOfflinePackService = (): OfflinePackService => {
  service ??= createOfflinePackService({
    storage: createOfflinePackStorageAdapter(),
    fetch: (url, init) => window.fetch(url, init),
    isOnline: readIsOnline,
    ownerStorage: getOwnerStorage(),
  });

  return service;
};

/**
 * 오프라인 팩 기능을 한 번만 시작한다 (모바일 셸이 지도를 만들기 전에 부른다 — docs/MobileSpec.md 17.5):
 * MapLibre에 로컬 우선 프로토콜(trailpack://)을 등록하고, 로그아웃·계정 전환(resetUserData) 때 받는 중인 것을 멈춘다
 */
export const startOfflinePackRuntime = (): OfflinePackService => {
  const offlinePacks = getOfflinePackService();

  if (isStarted) {
    return offlinePacks;
  }

  isStarted = true;
  addProtocol(
    OFFLINE_PACK_PROTOCOL,
    createOfflinePackProtocolHandler({
      storage: createOfflinePackStorageAdapter(),
      fetch: (url, init) => window.fetch(url, init),
      isOnline: readIsOnline,
      getTileIndex: offlinePacks.getTileIndex,
      getBaseTileTemplate: offlinePacks.getBaseTileTemplate,
    }),
  );
  onUserDataReset(() => {
    offlinePacks.cancelAllDownloads();
  });

  return offlinePacks;
};

/**
 * 설정의 "로그아웃": 이 기기의 오프라인 팩을 모두 지우고(남긴 계정 id 포함) 계정에서 로그아웃한다 (docs/MobileSpec.md 17.7).
 * 먼저 지운다 — 로그아웃 뒤 새로 마운트된 셸이 남은 계정 id로 팩을 다시 보이지 않게. 지우기가 실패해도 로그아웃은 한다.
 * 세션 만료·계정 전환(resetUserData)만으로는 지우지 않는다 — 산에서 세션이 끊겨도 팩을 쓸 수 있게
 */
export const signOutAndClearOfflinePacks = async (): Promise<void> => {
  try {
    await getOfflinePackService().clearForSignOut();
  } finally {
    await signOutAccount();
  }
};
