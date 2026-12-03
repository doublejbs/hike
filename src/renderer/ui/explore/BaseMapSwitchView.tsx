import { useId, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { BaseMapId } from '@renderer/model/BaseMapId';
import { useLayerStore } from '@renderer/state/LayerStore';
import { getNextBaseMapId } from '@renderer/util/BaseMapVisibility';

interface BaseMapOption {
  id: BaseMapId;
  label: string;
}

const BASE_MAP_OPTIONS: BaseMapOption[] = [
  { id: BaseMapId.SATELLITE, label: '위성영상' },
  { id: BaseMapId.STANDARD, label: '일반 지도' },
];

/** 방향키 → 이동 칸 수 (라디오 그룹 관례: 왼쪽·위 = 이전, 오른쪽·아래 = 다음) */
const KEY_STEPS: Partial<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowUp: -1,
  ArrowRight: 1,
  ArrowDown: 1,
};

/** 레이어 패널 맨 위 "배경 지도" 선택 (위성영상 / 일반 지도) */
export const BaseMapSwitchView = () => {
  const baseMap = useLayerStore((state) => state.baseMap);
  const setBaseMap = useLayerStore((state) => state.setBaseMap);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const labelId = useId();

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = KEY_STEPS[event.key];

    if (step === undefined) {
      return;
    }

    event.preventDefault();

    const nextBaseMap = getNextBaseMapId(baseMap, step);
    const nextIndex = BASE_MAP_OPTIONS.findIndex((option) => option.id === nextBaseMap);

    setBaseMap(nextBaseMap);
    optionRefs.current[nextIndex]?.focus();
  };

  return (
    <div className="base-map-switch">
      <span id={labelId} className="caps base-map-switch__label">
        배경 지도
      </span>
      <div
        className="base-map-switch__options"
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={handleKeyDown}
      >
        {BASE_MAP_OPTIONS.map((option, index) => {
          const isSelected = option.id === baseMap;

          return (
            <button
              key={option.id}
              ref={(element) => {
                optionRefs.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected ? 0 : -1}
              className={`base-map-switch__option${isSelected ? ' base-map-switch__option--active' : ''}`}
              onClick={() => setBaseMap(option.id)}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
