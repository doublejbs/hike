import type { DaylightPlan } from '@shared/model/DaylightPlan';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { CalloutView } from '@renderer/ui/common/CalloutView';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { formatClock, formatDuration, formatSignedMinutes } from '@renderer/util/Format';
import { HOURS_PER_DAY, useDaylightCardState } from './useDaylightCardState';

interface Props {
  daylight: DaylightPlan;
  /** 소요 시간이 시간표 기준(휴식·머묾 포함)인지 (F27-C) */
  includesBreaks: boolean;
  /** 숙박이 있어 1일차 기준으로 계산했는지 (F30) */
  isFirstDayBasis: boolean;
}

const TIMELINE_TICKS = [0, 6, 12, 18, 24];
/** 시각 눈금 라벨 자릿수 */
const TICK_LABEL_DIGITS = 2;
/** 아주 짧은 산행도 타임라인에서 보이도록 하는 최소 막대 폭 (하루 대비 비율) */
const MIN_HIKE_BAR_FRACTION = 0.004;
const LABEL_ICON_SIZE = 11;
const SECONDS_PER_MINUTE = 60;
/** 야간 산행은 다음 일몰까지의 시간이 의미 없으므로 여유 대신 표시한다 */
const NIGHT_HIKE_MARGIN_TEXT = '야간';

const toPercent = (fraction: number): string => `${(fraction * 100).toFixed(2)}%`;

export const DaylightCardView = ({ daylight, includesBreaks, isFirstDayBasis }: Props) => {
  const {
    departure,
    arrival,
    sunrise,
    sunset,
    dusk,
    dayStart,
    dayEnd,
    duskEnd,
    hikeStart,
    hikeEnd,
    durationSeconds,
    level,
    isTight,
    hasDarkStretch,
    showsPreDawnNotice,
    tightNotice,
    durationNote,
  } = useDaylightCardState(daylight, includesBreaks, isFirstDayBasis);
  const darkDuration = formatDuration(daylight.darkMinutes * SECONDS_PER_MINUTE);

  return (
    <div className="daylight">
      <div className="daylight__grid">
        <div className="daylight__item">
          <span className="kpi__label">
            <IconView name={IconName.SUN} size={LABEL_ICON_SIZE} /> 일출
          </span>
          <span className="num">{formatClock(sunrise)}</span>
        </div>
        <div className="daylight__item">
          <span className="kpi__label">
            <IconView name={IconName.SUNSET} size={LABEL_ICON_SIZE} /> 일몰
          </span>
          <span className="num">{formatClock(sunset)}</span>
        </div>
        <div className="daylight__item">
          <span className="kpi__label">시민박명 종료</span>
          <span className="num">{formatClock(dusk)}</span>
        </div>
        <div className="daylight__item">
          <span className="kpi__label">
            <IconView name={IconName.CLOCK} size={LABEL_ICON_SIZE} /> 예상 하산
          </span>
          <span className="num">{formatClock(arrival)}</span>
        </div>
        <div className="daylight__item">
          <span className="kpi__label">일몰까지 여유</span>
          <span className={`num daylight__margin daylight__margin--${level}`}>
            {daylight.isNightHike ? NIGHT_HIKE_MARGIN_TEXT : formatSignedMinutes(daylight.marginMinutes)}
          </span>
        </div>
        <div className="daylight__item">
          <span className="kpi__label">어둠 속 이동</span>
          <span className="num">{darkDuration}</span>
        </div>
      </div>
      <div className="daylight__timeline" aria-hidden="true">
        <div className="daylight__day" style={{ left: toPercent(dayStart), width: toPercent(dayEnd - dayStart) }} />
        <div className="daylight__dusk" style={{ left: toPercent(dayEnd), width: toPercent(duskEnd - dayEnd) }} />
        <div
          className={`daylight__hike daylight__hike--${level}`}
          style={{ left: toPercent(hikeStart), width: toPercent(Math.max(MIN_HIKE_BAR_FRACTION, hikeEnd - hikeStart)) }}
        />
        {TIMELINE_TICKS.map((hour) => (
          <span key={hour} className="daylight__tick num" style={{ left: toPercent(hour / HOURS_PER_DAY) }}>
            {String(hour).padStart(TICK_LABEL_DIGITS, '0')}
          </span>
        ))}
      </div>
      <div className="daylight__legend faint">
        산행 {formatClock(departure)}–{formatClock(arrival)} · {formatDuration(durationSeconds)}
        {durationNote ? ` (${durationNote})` : null}
      </div>
      {daylight.arrivesAfterSunset ? (
        <CalloutView level={ToastLevel.DANGER} title="일몰 이후 하산">
          예상 하산 시각이 일몰보다 {formatDuration(-daylight.marginMinutes * SECONDS_PER_MINUTE)} 늦습니다. 출발을
          앞당기거나 경로를 줄이고 헤드랜턴을 준비하세요.
        </CalloutView>
      ) : null}
      {isTight ? (
        <CalloutView level={ToastLevel.WARNING} title="일몰 여유 부족">
          {tightNotice}
        </CalloutView>
      ) : null}
      {daylight.isNightHike ? (
        <CalloutView level={ToastLevel.WARNING} title="야간 산행">
          전 구간 야간 산행입니다. 헤드랜턴과 야간 장비를 준비하세요.
        </CalloutView>
      ) : null}
      {hasDarkStretch ? (
        <CalloutView level={ToastLevel.WARNING} title="어둠 속 이동">
          산행 중 약 {darkDuration}을 어둠 속에서 이동합니다. 헤드랜턴을 준비하세요.
        </CalloutView>
      ) : null}
      {showsPreDawnNotice ? (
        <CalloutView level={ToastLevel.INFO}>일출 전 출발입니다. 초반 구간은 어둠 속에서 이동합니다.</CalloutView>
      ) : null}
    </div>
  );
};
