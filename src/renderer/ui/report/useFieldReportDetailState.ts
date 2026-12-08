import { useEffect, useState } from 'react';
import type { FieldReport } from '@shared/report/FieldReport';
import { FIELD_REPORT_KIND_META } from '@shared/report/FieldReportKindMeta';
import { formatFieldReportAgeLabel, formatFieldReportExpiry } from '@shared/report/FieldReportTime';
import { fieldReportService } from '@renderer/service/FieldReportService';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';
import { formatCoordinate, formatElevation } from '@renderer/util/Format';

/** 경과 시간 표시를 다시 계산하는 주기 (ms) */
const CLOCK_TICK_MS = 60_000;

/**
 * 현장 제보 한 건의 표시·삭제 상태 (F22 — 데스크탑 인스펙터와 모바일 시트 공용).
 * 경과 시간·만료까지는 1분마다 다시 계산한다. 내 제보면 "삭제" → 확인 단계 → 지우기.
 */
export const useFieldReportDetailState = (report: FieldReport) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const isDeleting = useFieldReportStore((state) => state.deletingIds.includes(report.id));
  const meta = FIELD_REPORT_KIND_META[report.kind];

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, CLOCK_TICK_MS);

    return () => {
      clearInterval(timer);
    };
  }, []);

  // 다른 제보로 바뀌면 확인 단계를 닫는다
  useEffect(() => {
    setIsConfirmingDelete(false);
  }, [report.id]);

  const handleRequestDelete = () => {
    setIsConfirmingDelete(true);
  };

  const handleCancelDelete = () => {
    setIsConfirmingDelete(false);
  };

  const handleConfirmDelete = () => {
    setIsConfirmingDelete(false);
    void fieldReportService.deleteReport(report.id);
  };

  return {
    kindLabel: meta.label,
    kindHint: meta.hint,
    kindColor: meta.color,
    kindGlyph: meta.glyph,
    note: report.note,
    ageLabel: formatFieldReportAgeLabel(report.createdAtMs, nowMs),
    expiryLabel: formatFieldReportExpiry(report.expiresAtMs, nowMs),
    coordinateText: formatCoordinate(report.point.lat, report.point.lng),
    elevationText: report.elevation === null ? null : formatElevation(report.elevation),
    canDelete: report.isMine,
    isConfirmingDelete,
    isDeleting,
    handleRequestDelete,
    handleCancelDelete,
    handleConfirmDelete,
  };
};
