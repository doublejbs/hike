import type { DeviceStorage } from '@mobile/util/DeviceStorage';

/**
 * 마지막으로 로그인한 계정 id를 기기에 남기는 키 (docs/MobileSpec.md 17.7).
 * 세션이 만료된 채 오프라인이어도 그 계정의 오프라인 팩만 보이게 한다. 로그아웃하면 지운다
 */
export const OFFLINE_PACK_OWNER_STORAGE_KEY = 'trail-studio.mobile.offline-owner.v1';

const MAX_USER_ID_LENGTH = 128;

/** 로그아웃할 때 지우려면 removeItem도 필요하다 */
export type OwnerStorage = DeviceStorage & Pick<Storage, 'removeItem'>;

/** 저장된 계정 id. 없거나 형식이 틀리면 null */
export const loadOfflinePackOwner = (storage: OwnerStorage | null): string | null => {
  if (storage === null) {
    return null;
  }

  try {
    const value = storage.getItem(OFFLINE_PACK_OWNER_STORAGE_KEY);

    return value !== null && value.length > 0 && value.length <= MAX_USER_ID_LENGTH ? value : null;
  } catch {
    return null;
  }
};

/** 로그인한 계정 id를 남긴다 (저장에 실패해도 화면은 지금 계정으로 동작한다) */
export const saveOfflinePackOwner = (storage: OwnerStorage | null, userId: string): void => {
  try {
    storage?.setItem(OFFLINE_PACK_OWNER_STORAGE_KEY, userId);
  } catch {
    // 저장 공간이 없거나 막힘
  }
};

/** 로그아웃 — 남긴 계정 id를 지운다 */
export const clearOfflinePackOwner = (storage: OwnerStorage | null): void => {
  try {
    storage?.removeItem(OFFLINE_PACK_OWNER_STORAGE_KEY);
  } catch {
    // 지울 수 없으면 둔다 (팩 파일은 따로 지운다)
  }
};

/** 지금 보일 팩의 계정: 로그인했으면 그 계정, 아니면 마지막으로 알려진 계정 */
export const resolveOfflinePackOwner = (
  signedInUserId: string | null,
  storedOwnerId: string | null,
): string | null => signedInUserId ?? storedOwnerId;
