import { dismissDevicePlanImport, importDevicePlans } from '@renderer/cloud/DevicePlanImport';
import { DeviceImportStatus } from '@renderer/model/DeviceImportStatus';
import { refreshPlans } from '@renderer/service/PlanService';
import { useDeviceImportStore } from '@renderer/state/DeviceImportStore';

/** "기기 계획 가져오기" 배너 */
export const useDevicePlanImportState = () => {
  const status = useDeviceImportStore((state) => state.status);
  const count = useDeviceImportStore((state) => state.count);

  const handleImport = () => {
    void importDevicePlans(refreshPlans);
  };

  const handleDismiss = () => {
    dismissDevicePlanImport();
  };

  return {
    isVisible: status !== DeviceImportStatus.HIDDEN,
    isImporting: status === DeviceImportStatus.IMPORTING,
    count,
    handleImport,
    handleDismiss,
  };
};
