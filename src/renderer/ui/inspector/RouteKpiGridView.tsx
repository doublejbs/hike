import type { DifficultyGrade } from '@shared/model/DifficultyGrade';
import type { RouteStats } from '@shared/model/RouteStats';
import type { SacScale } from '@shared/model/SacScale';
import { DIFFICULTY_META, SAC_SCALE_META } from '@renderer/data/ObjectCatalog';
import { formatDuration } from '@renderer/util/Format';
import { KpiCellView } from './KpiCellView';

interface Props {
  stats: RouteStats;
  difficulty: DifficultyGrade | null;
  maxSacScale: SacScale | undefined;
}

const splitDistance = (meters: number): { value: string; unit: string } =>
  meters < 1000 ? { value: String(Math.round(meters)), unit: 'm' } : { value: (meters / 1000).toFixed(2), unit: 'km' };

const formatMeters = (meters: number): string => Math.round(meters).toLocaleString('en-US');

export const RouteKpiGridView = ({ stats, difficulty, maxSacScale }: Props) => {
  const distance = splitDistance(stats.distance);

  return (
    <div className="kpi-grid">
      <KpiCellView label="거리" value={distance.value} unit={distance.unit} />
      <KpiCellView label="예상 시간" value={formatDuration(stats.durationSeconds)} sub="Tobler · 휴식 제외" />
      <KpiCellView
        label="난이도"
        value={
          difficulty ? <span className={`chip ${DIFFICULTY_META[difficulty].chip}`}>{DIFFICULTY_META[difficulty].label}</span> : '—'
        }
        sub={maxSacScale ? `최대 ${SAC_SCALE_META[maxSacScale].code} ${SAC_SCALE_META[maxSacScale].label}` : 'sac_scale 없음'}
      />
      <KpiCellView label="누적 상승" value={`+${formatMeters(stats.ascent)}`} unit="m" />
      <KpiCellView label="누적 하강" value={`−${formatMeters(stats.descent)}`} unit="m" />
      <KpiCellView label="평균 경사" value={stats.averageGrade.toFixed(1)} unit="%" />
      <KpiCellView label="최고 고도" value={formatMeters(stats.maxElevation)} unit="m" />
      <KpiCellView label="최저 고도" value={formatMeters(stats.minElevation)} unit="m" />
      <KpiCellView label="최대 경사" value={stats.maxGrade.toFixed(1)} unit="%" />
    </div>
  );
};
