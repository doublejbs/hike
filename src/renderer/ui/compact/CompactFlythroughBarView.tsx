import type { ChangeEvent } from 'react';
import { FLYTHROUGH_SPEEDS, useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { formatDistance } from '@renderer/util/Format';

/** 좁은 화면 가상 등산 컨트롤 (F33): 재생·일시정지, 진행 막대, 배속(누를 때마다 다음 배속), 종료 */
export const CompactFlythroughBarView = () => {
  const isPlaying = useFlythroughStore((state) => state.isPlaying);
  const distance = useFlythroughStore((state) => state.distance);
  const speed = useFlythroughStore((state) => state.speed);
  const { togglePlaying, setDistance, setSpeed, exit } = useFlythroughStore.getState();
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

  const handleCycleSpeed = () => {
    const index = FLYTHROUGH_SPEEDS.indexOf(speed);
    const next = FLYTHROUGH_SPEEDS[(index + 1) % FLYTHROUGH_SPEEDS.length] ?? speed;

    setSpeed(next);
  };

  return (
    <div className="compact-fly-bar" role="toolbar" aria-label="가상 등산 컨트롤">
      <button
        type="button"
        className="fly-bar__play"
        aria-label={isPlaying ? '일시정지' : '재생'}
        onClick={handleTogglePlaying}
      >
        <IconView name={isPlaying ? IconName.PAUSE : IconName.PLAY} size={14} />
      </button>
      <div className="compact-fly-bar__scrub">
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
        <span className="compact-fly-bar__position num">
          {formatDistance(distance)} <span className="faint">/ {formatDistance(total)}</span>
        </span>
      </div>
      <button type="button" className="btn btn--sm compact-fly-bar__speed num" aria-label={`배속 ${speed}×, 눌러서 바꾸기`} onClick={handleCycleSpeed}>
        {speed}×
      </button>
      <button type="button" className="icon-btn compact-fly-bar__exit" aria-label="가상 등산 종료" onClick={exit}>
        <IconView name={IconName.CLOSE} size={13} />
      </button>
    </div>
  );
};
