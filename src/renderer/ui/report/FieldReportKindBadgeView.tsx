import type { CSSProperties } from 'react';

interface Props {
  label: string;
  color: string;
  glyph: string;
}

/** 제보 종류 배지: 종류 색 원 + 글자 + 이름 (지도 마커와 같은 모양) */
export const FieldReportKindBadgeView = ({ label, color, glyph }: Props) => (
  <span className="report-kind-badge" style={{ '--report-color': color } as CSSProperties}>
    <span className="report-kind-badge__dot" aria-hidden="true">
      {glyph}
    </span>
    <span>{label}</span>
  </span>
);
