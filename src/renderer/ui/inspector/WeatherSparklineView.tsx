interface Props {
  label: string;
  unit: string;
  values: number[];
  color: string;
  /** 강조할 인덱스(산행 시간대) */
  highlight: boolean[];
  /** 이 값 이상이면 주의선 표시 */
  threshold?: number;
}

const WIDTH = 300;
const HEIGHT = 34;
const PADDING = 3;

/** 48시간 스파크라인 (viewBox 고정, 폭은 컨테이너에 맞춤) */
export const WeatherSparklineView = ({ label, unit, values, color, highlight, threshold }: Props) => {
  if (values.length < 2) {
    return null;
  }

  const min = Math.min(...values, threshold ?? Number.POSITIVE_INFINITY);
  const max = Math.max(...values, threshold ?? Number.NEGATIVE_INFINITY);
  const span = max - min || 1;
  const step = WIDTH / (values.length - 1);
  const toY = (value: number) => PADDING + (HEIGHT - PADDING * 2) * (1 - (value - min) / span);
  const line = values.map((value, index) => `${index === 0 ? 'M' : 'L'}${(index * step).toFixed(1)} ${toY(value).toFixed(1)}`).join(' ');
  const first = highlight.indexOf(true);
  const last = highlight.lastIndexOf(true);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);

  return (
    <div className="sparkline">
      <div className="sparkline__meta">
        <span className="caps">{label}</span>
        <span className="num faint">
          {minValue.toFixed(0)}–{maxValue.toFixed(0)} {unit}
        </span>
      </div>
      <svg className="sparkline__svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        {first >= 0 ? (
          <rect
            x={Math.max(0, first * step - step / 2)}
            y={0}
            width={Math.max(step, (last - first + 1) * step)}
            height={HEIGHT}
            className="sparkline__window"
          />
        ) : null}
        {threshold !== undefined ? (
          <line x1={0} x2={WIDTH} y1={toY(threshold)} y2={toY(threshold)} className="sparkline__threshold" />
        ) : null}
        <path d={line} fill="none" stroke={color} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
};
