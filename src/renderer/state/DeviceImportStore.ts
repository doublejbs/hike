import { create } from 'zustand';
import { DeviceImportStatus } from '@renderer/model/DeviceImportStatus';

interface DeviceImportState {
  status: DeviceImportStatus;
  /** 기기에 저장된 계획 수 */
  count: number;
  offer: (count: number) => void;
  setImporting: () => void;
  hide: () => void;
}

export const useDeviceImportStore = create<DeviceImportState>()((set) => ({
  status: DeviceImportStatus.HIDDEN,
  count: 0,
  offer: (count) => set({ status: DeviceImportStatus.OFFERED, count }),
  setImporting: () => set({ status: DeviceImportStatus.IMPORTING }),
  hide: () => set({ status: DeviceImportStatus.HIDDEN, count: 0 }),
}));
