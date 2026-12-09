import type { ChangeEvent } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import {
  DEFAULT_OVERNIGHT_DEPARTURE,
  isOvernightTime,
  resizeOvernights,
  setOvernightAt,
} from '@shared/domain/route/TimetableSettingsRules';
import { useRouteStore } from '@renderer/state/RouteStore';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import { describeOvernightLockLabel } from '@renderer/util/TimetableDisplay';

interface Params {
  settings: TimetableSettings;
  waypointCount: number;
}

/**
 * 시간표 표의 숙박 토글·다음 날 출발 시각 입력 (F30-C·D).
 * 다일 산행(PaidFeature.MULTI_DAY)이 잠겼으면 토글 대신 잠금 표시를 하고, 저장된 숙박은 지우지 않는다.
 * type="time"은 값이 완성될 때만 change가 오므로 draft 없이 바로 반영한다(완성되지 않은 값은 무시)
 */
export const useTimetableOvernightState = ({ settings, waypointCount }: Params) => {
  const setTimetable = useRouteStore((state) => state.setTimetable);
  const {
    isAvailable: isMultiDayAvailable,
    openActionLabel,
    handleOpenSubscription,
  } = usePaidFeature(PaidFeature.MULTI_DAY);
  const overnights = resizeOvernights(settings.overnights ?? [], waypointCount);

  /** 숙박 지점이면 저장된 다음 날 출발 시각, 아니면 켤 때 쓸 기본 시각 */
  const readOvernightInput = (index: number): string => overnights[index] ?? DEFAULT_OVERNIGHT_DEPARTURE;

  const applyOvernight = (index: number, value: string | null) => {
    setTimetable({ ...settings, overnights: setOvernightAt(overnights, waypointCount, index, value) });
  };

  const handleOvernightToggle = (index: number, event: ChangeEvent<HTMLInputElement>) => {
    applyOvernight(index, event.target.checked ? DEFAULT_OVERNIGHT_DEPARTURE : null);
  };

  const handleOvernightTimeChange = (index: number, event: ChangeEvent<HTMLInputElement>) => {
    const { value } = event.target;

    if (!isOvernightTime(value)) {
      return;
    }

    applyOvernight(index, value);
  };

  const handleOvernightLockClick = () => {
    handleOpenSubscription();
  };

  return {
    isMultiDayAvailable,
    overnightLockLabel: describeOvernightLockLabel(openActionLabel),
    readOvernightInput,
    handleOvernightToggle,
    handleOvernightTimeChange,
    handleOvernightLockClick,
  };
};
