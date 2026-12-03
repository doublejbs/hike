import type { ChangeEvent } from 'react';
import { FlythroughMode } from '@renderer/model/FlythroughMode';
import { FLYTHROUGH_SPEEDS, FLYTHROUGH_STEP_METERS, useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { formatDistance } from '@renderer/util/Format';

const MODES: Array<{ mode: FlythroughMode; label: string; icon: IconName }> = [
  { mode: FlythroughMode.FIRST_PERSON, label: '1인칭', icon: IconName.EYE },
  { mode: FlythroughMode.CHASE, label: '추적', icon: IconName.CAMERA },
  { mode: FlythroughMode.ORBIT, label: '조감', icon: IconName.ORBIT },
];

/** 하단 가상 등산 컨트롤: 재생 · 스텝 · 스크럽 · 배속 · 시점 · 종료 */
export const FlythroughBarView = () => {
  const isPlaying = useFlythroughStore((state) => state.isPlaying);
  const distance = useFlythroughStore((state) => state.distance);
  const speed = useFlythroughStore((state) => state.speed);
  const mode = useFlythroughStore((state) => state.mode);
  const { togglePlaying, setDistance, setSpeed, setMode, exit } = useFlythroughStore.getState();
  const total = useRouteStore((state) => state.profile.at(-1)?.distance ?? 0);

  const handleTogglePlaying = () => {
    if (!isPlaying && distance >= total) {
      setDistance(0);
    }

    togglePlaying();
  };

  const handleScrub = (event: ChangeEvent<HTMLInputElement>) => {
    setDistance(Number(event.target.value));
  };

  return (
    <div className="fly-bar" role="toolbar" aria-label="가상 등산 컨트롤">
      <div className="fly-bar__group">
        <button
          type="button"
          className="icon-btn"
          aria-label="뒤로"
          title="뒤로 (←)"
          onClick={() => setDistance(distance - FLYTHROUGH_STEP_METERS)}
        >
          <IconView name={IconName.STEP_BACK} size={12} />
        </button>
        <button
          type="button"
          className="fly-bar__play"
          aria-label={isPlaying ? '일시정지' : '재생'}
          title={isPlaying ? '일시정지 (Space)' : '재생 (Space)'}
          onClick={handleTogglePlaying}
        >
          <IconView name={isPlaying ? IconName.PAUSE : IconName.PLAY} size={12} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="앞으로"
          title="앞으로 (→)"
          onClick={() => setDistance(Math.min(total, distance + FLYTHROUGH_STEP_METERS))}
        >
          <IconView name={IconName.STEP_FORWARD} size={12} />
        </button>
      </div>
      <div className="fly-bar__scrub">
        <input
          className="range"
          type="range"
          min={0}
          max={Math.max(1, total)}
          step={1}
          value={Math.min(distance, total)}
          aria-label="진행 위치"
          onChange={handleScrub}
        />
        <span className="fly-bar__position num">
          {formatDistance(distance)} <span className="faint">/ {formatDistance(total)}</span>
        </span>
      </div>
      <div className="segmented" role="radiogroup" aria-label="배속">
        {FLYTHROUGH_SPEEDS.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={speed === value}
            className={`segmented__item num${speed === value ? ' segmented__item--active' : ''}`}
            onClick={() => setSpeed(value)}
          >
            {value}×
          </button>
        ))}
      </div>
      <div className="segmented" role="radiogroup" aria-label="시점">
        {MODES.map((item) => (
          <button
            key={item.mode}
            type="button"
            role="radio"
            aria-checked={mode === item.mode}
            className={`segmented__item${mode === item.mode ? ' segmented__item--active' : ''}`}
            onClick={() => setMode(item.mode)}
          >
            <IconView name={item.icon} size={12} />
            {item.label}
          </button>
        ))}
      </div>
      <button type="button" className="btn btn--sm btn--ghost" onClick={exit} title="종료 (Esc)">
        <IconView name={IconName.CLOSE} size={11} />
        종료
        <kbd className="kbd">Esc</kbd>
      </button>
    </div>
  );
};
