import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { useAccountDeleteStore } from '@renderer/state/AccountDeleteStore';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { showToast } from '@renderer/state/ToastStore';
import { BillingFunction } from './BillingFunction';
import { ACCOUNT_DELETE_DONE_MESSAGE, describeAccountDeleteError } from './AccountDeleteMessage';
import { signOutAccount } from './AccountService';
import { getCloudClient } from './CloudClient';
import { getActiveCloudSession } from './CloudSession';
import { readBillingErrorCode } from './SupabaseBillingGateway';

export const openAccountDeleteDialog = (): void => {
  useAccountDeleteStore.getState().open();
};

export const closeAccountDeleteDialog = (): void => {
  if (useAccountDeleteStore.getState().isDeleting) {
    return;
  }

  useAccountDeleteStore.getState().close();
};

/** 서버에 계정 삭제를 요청한다. 성공하면 이 기기의 세션을 지우고 비로그인 상태로 돌아간다 */
export const confirmAccountDelete = async (): Promise<void> => {
  const store = useAccountDeleteStore.getState();

  if (store.isDeleting) {
    return;
  }

  if (getActiveCloudSession() === null) {
    store.failDeleting(describeAccountDeleteError(BillingErrorCode.UNAUTHORIZED));

    return;
  }

  store.beginDeleting();

  try {
    const client = await getCloudClient();
    const { data, error } = await client.functions.invoke(BillingFunction.ACCOUNT_DELETE, { body: {} });

    if (error) {
      useAccountDeleteStore.getState().failDeleting(describeAccountDeleteError(await readBillingErrorCode(error)));

      return;
    }

    if (typeof data !== 'object' || data === null || (data as { ok?: unknown }).ok !== true) {
      useAccountDeleteStore.getState().failDeleting(describeAccountDeleteError(BillingErrorCode.UNKNOWN));

      return;
    }
  } catch (error) {
    useAccountDeleteStore.getState().failDeleting(describeAccountDeleteError(await readBillingErrorCode(error)));

    return;
  }

  useAccountDeleteStore.getState().finishDeleting();
  await signOutAccount();
  showToast(ACCOUNT_DELETE_DONE_MESSAGE, ToastLevel.SUCCESS);
};
