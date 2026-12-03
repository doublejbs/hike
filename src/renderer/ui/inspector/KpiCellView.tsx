import type { ReactNode } from 'react';

interface Props {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
}

/** KPI 셀: 작은 대문자 라벨 + 큰 모노스페이스 수치 */
export const KpiCellView = ({ label, value, unit, sub }: Props) => (
  <div className="kpi">
    <span className="kpi__label">{label}</span>
    <span className="kpi__value num">
      {value}
      {unit ? <span className="kpi__unit">{unit}</span> : null}
    </span>
    {sub ? <span className="kpi__sub">{sub}</span> : null}
  </div>
);
