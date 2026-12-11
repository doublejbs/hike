import type { DifficultyGrade } from '@shared/model/DifficultyGrade';
import type { RouteStats } from '@shared/model/RouteStats';
import { DIFFICULTY_META } from '@renderer/data/ObjectCatalog';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { formatDistance, formatDuration } from '@renderer/util/Format';
import { WIDE_SCREEN_HINT } from './CompactDisplay';

interface Props {
  title: string;
  summary: string | null;
  stats: RouteStats | null;
  difficulty: DifficultyGrade | null;
  flyNote: string | null;
  onFly: () => void;
  onBack: () => void;
}

const formatMeters = (meters: number): string => `${Math.round(meters).toLocaleString('en-US')} m`;

/** 연 코스 요약: 이름·소개·지표, "가상 등산 보기", "다른 코스 보기" */
export const CourseDetailView = ({ title, summary, stats, difficulty, flyNote, onFly, onBack }: Props) => (
  <div className="course-detail">
    <div className="course-detail__header">
      <button type="button" className="icon-btn course-detail__back" aria-label="다른 코스 보기" onClick={onBack}>
        <IconView name={IconName.CLOSE} size={12} />
      </button>
      <div className="course-detail__heading">
        <h2 className="course-detail__title">{title}</h2>
        {summary ? <p className="course-detail__summary">{summary}</p> : null}
      </div>
    </div>
    <dl className="course-detail__stats">
      <div>
        <dt>거리</dt>
        <dd className="num">{stats ? formatDistance(stats.distance) : '—'}</dd>
      </div>
      <div>
        <dt>예상 시간</dt>
        <dd className="num">{stats ? formatDuration(stats.durationSeconds) : '—'}</dd>
      </div>
      <div>
        <dt>누적 상승</dt>
        <dd className="num">{stats ? `+${formatMeters(stats.ascent)}` : '—'}</dd>
      </div>
      <div>
        <dt>최고 고도</dt>
        <dd className="num">{stats ? formatMeters(stats.maxElevation) : '—'}</dd>
      </div>
      <div>
        <dt>난이도</dt>
        <dd>{difficulty ? <span className={`chip ${DIFFICULTY_META[difficulty].chip}`}>{DIFFICULTY_META[difficulty].label}</span> : '—'}</dd>
      </div>
    </dl>
    <button type="button" className="btn btn--primary course-detail__fly" disabled={!stats} onClick={onFly}>
      <IconView name={IconName.PLAY} size={12} />
      가상 등산 보기
    </button>
    {flyNote ? <p className="course-detail__note">{flyNote}</p> : null}
    <p className="course-detail__hint">{WIDE_SCREEN_HINT}</p>
  </div>
);
