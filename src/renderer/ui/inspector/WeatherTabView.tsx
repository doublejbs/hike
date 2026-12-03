import { PaidFeature } from '@shared/billing/PaidFeature';
import { LoadState } from '@renderer/model/LoadState';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { PaidFeatureLockView } from '@renderer/ui/billing/PaidFeatureLockView';
import { CalloutView } from '@renderer/ui/common/CalloutView';
import { EmptyStateView } from '@renderer/ui/common/EmptyStateView';
import { SkeletonRowsView } from '@renderer/ui/common/SkeletonRowsView';
import { formatDateTime, formatElevation } from '@renderer/util/Format';
import { describeWeatherCode } from '@renderer/util/WeatherCode';
import { useWeatherTabState, WIND_CAUTION_MS } from './useWeatherTabState';
import { WeatherGlyphView } from './WeatherGlyphView';
import { WeatherSparklineView } from './WeatherSparklineView';
import { WeatherTableView } from './WeatherTableView';

export const WeatherTabView = () => {
  const {
    isAvailable,
    weather,
    weatherState,
    mountain,
    hours,
    current,
    cautions,
    isInWindow,
    hasWindowOverlap,
    scopeLabel,
  } = useWeatherTabState();

  if (!isAvailable) {
    return <PaidFeatureLockView feature={PaidFeature.WEATHER} />;
  }

  if (!mountain) {
    return <EmptyStateView title="선택된 산이 없습니다" hint="산을 선택하면 정상 고도 기준 48시간 예보를 불러옵니다." />;
  }

  if (weatherState === LoadState.LOADING) {
    return (
      <div className="inspector-body">
        <div className="inspector-section">
          <SkeletonRowsView rows={6} />
        </div>
      </div>
    );
  }

  if (!weather || hours.length === 0 || !current) {
    return <EmptyStateView title="예보를 불러오지 못했습니다" hint="네트워크 상태를 확인한 뒤 산을 다시 선택하세요." />;
  }

  const info = describeWeatherCode(current.weatherCode);
  const highlight = hours.map(isInWindow);

  return (
    <div className="inspector-body">
      <div className="weather-now">
        <WeatherGlyphView glyph={info.glyph} size={28} />
        <div className="weather-now__main">
          <span className="weather-now__temp num">{current.temperature.toFixed(0)}°C</span>
          <span className="weather-now__label">
            {info.label} · 체감 <span className="num">{current.apparentTemperature.toFixed(0)}°</span>
          </span>
        </div>
        <div className="weather-now__meta num">
          <span>{mountain.name} 정상</span>
          <span className="faint">{formatElevation(weather.elevation)} 보정</span>
          <span className="faint">{formatDateTime(new Date(weather.fetchedAt))} 갱신</span>
        </div>
      </div>

      <div className="inspector-section">
        {cautions.length === 0 ? (
          <CalloutView title={`${scopeLabel} 특이 사항 없음`}>
            강풍·강수·혹한 기준(풍속 {WIND_CAUTION_MS} m/s, 강수확률 60%, 체감 −10°C)을 넘는 시간이 없습니다.
          </CalloutView>
        ) : (
          cautions.map((caution) => (
            <CalloutView key={caution.key} level={ToastLevel.WARNING} title={caution.title}>
              {caution.detail}
            </CalloutView>
          ))
        )}
      </div>

      <div className="inspector-section">
        <div className="inspector-section__header">
          <span className="caps">48H 추이</span>
          {hasWindowOverlap ? (
            <span className="weather-window-legend">
              <span className="weather-window-legend__swatch" /> 산행 시간대
            </span>
          ) : (
            <span className="faint">산행 시간대가 예보 범위 밖</span>
          )}
        </div>
        <WeatherSparklineView
          label="기온"
          unit="°C"
          values={hours.map((hour) => hour.temperature)}
          color="#EC9A3C"
          highlight={highlight}
        />
        <WeatherSparklineView
          label="풍속"
          unit="m/s"
          values={hours.map((hour) => hour.windSpeed)}
          color="#4C90F0"
          highlight={highlight}
          threshold={WIND_CAUTION_MS}
        />
        <WeatherSparklineView
          label="강수확률"
          unit="%"
          values={hours.map((hour) => hour.precipitationProbability)}
          color="#13C9BA"
          highlight={highlight}
        />
      </div>

      <div className="inspector-section inspector-section--flush">
        <WeatherTableView hours={hours} isInWindow={isInWindow} />
      </div>
    </div>
  );
};
