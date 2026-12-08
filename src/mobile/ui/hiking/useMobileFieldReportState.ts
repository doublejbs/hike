import { useEffect, useState } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { LocationFix } from '@shared/model/LocationFix';
import { useFieldReportLayerSync } from '@renderer/map/useFieldReportLayerSync';
import { FieldReportComposeStep } from '@renderer/model/FieldReportComposeStep';
import { fieldReportService, isFieldReportEnabled } from '@renderer/service/FieldReportService';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';
import { useMobileFieldReportTap } from '@mobile/map/useMobileFieldReportTap';
import { FieldReportPointSource } from '@mobile/model/FieldReportPointSource';
import { resolveFieldReportStartPoint } from '@mobile/util/FieldReportStartPoint';

const readMapCenter = (map: MaplibreMap | null): GeoPoint | null => {
  if (map === null) {
    return null;
  }

  const center = map.getCenter();

  return { lng: center.lng, lat: center.lat };
};

/** 위치 출처 안내 (작성 시트) */
const POINT_SOURCE_LABELS: Record<FieldReportPointSource, string> = {
  [FieldReportPointSource.LOCATION]: '현재 위치',
  [FieldReportPointSource.MAP_CENTER]: '지도 가운데 십자선 위치',
};

/**
 * 계획 상세(현재 위치 화면)의 현장 제보 (docs/MobileSpec.md 16): 지도 레이어(늘 켬)·마커 탭, 하단 "제보" 버튼,
 * 작성 시트·십자선 모드·제보 시트. 화면이 내려가면 작성과 시트를 닫는다.
 */
export const useMobileFieldReportState = (fix: LocationFix | null) => {
  // 산행 지도 (스타일을 불러온 뒤 MobileHikingMapView가 알린다)
  const [map, setMap] = useState<MaplibreMap | null>(null);
  const step = useFieldReportStore((state) => state.step);
  const selectedReport = useFieldReportStore((state) =>
    state.selectedId === null ? null : (state.reports.find((report) => report.id === state.selectedId) ?? null),
  );
  const [pointSource, setPointSource] = useState(FieldReportPointSource.MAP_CENTER);
  const isEnabled = isFieldReportEnabled();

  useFieldReportLayerSync(map, isEnabled);
  useMobileFieldReportTap(map);

  useEffect(
    () => () => {
      fieldReportService.cancelCompose();
      useFieldReportStore.getState().selectReport(null);
    },
    [],
  );

  /** 하단 "제보": 로그인·연결 확인 뒤 최근 위치(100 m 이내) 또는 지도 가운데로 작성 시트를 연다 */
  const handleStartReport = () => {
    if (!fieldReportService.requestReport()) {
      return;
    }

    useFieldReportStore.getState().selectReport(null);

    const start = resolveFieldReportStartPoint({ fix, nowMs: Date.now(), mapCenter: readMapCenter(map) });

    if (start === null) {
      setPointSource(FieldReportPointSource.MAP_CENTER);
      fieldReportService.startPicking();

      return;
    }

    setPointSource(start.source);
    fieldReportService.pickLocation(start.point);
  };

  /** 십자선 모드에서 "이 위치로" — 지도 가운데를 제보 위치로 */
  const handleConfirmPick = () => {
    const center = readMapCenter(map);

    if (center !== null) {
      setPointSource(FieldReportPointSource.MAP_CENTER);
      fieldReportService.pickLocation(center);
    }
  };

  /** 십자선 모드 취소 — 작성 시트로 돌아간다 (위치가 없었으면 작성을 끝낸다) */
  const handleCancelPick = () => {
    useFieldReportStore.getState().resumeEditing();
  };

  const handleCloseDetail = () => {
    useFieldReportStore.getState().selectReport(null);
  };

  return {
    handleMapReady: setMap,
    isReportEnabled: isEnabled,
    isPicking: step === FieldReportComposeStep.PICKING,
    /** 지도가 준비되어 가운데 좌표를 읽을 수 있는지 ("이 위치로"는 그때만 누를 수 있다) */
    canConfirmPick: map !== null,
    pointSourceLabel: POINT_SOURCE_LABELS[pointSource],
    selectedReport,
    handleStartReport,
    handleConfirmPick,
    handleCancelPick,
    handleCloseDetail,
  };
};
