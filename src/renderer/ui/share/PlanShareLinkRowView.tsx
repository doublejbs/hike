import type { FocusEvent } from 'react';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';

interface Props {
  id: string;
  label: string;
  isEnabled: boolean;
  canToggle: boolean;
  /** 켜져 있고 기준 주소가 있으면 주소, 아니면 null */
  url: string | null;
  onToggle: () => void;
  onCopy: () => void;
  onFocusUrl: (event: FocusEvent<HTMLInputElement>) => void;
}

/** 공유 링크 한 줄: 켜기·끄기 스위치, 주소(읽기 전용 입력 — 직접 선택해 복사할 수 있다), 복사 버튼 */
export const PlanShareLinkRowView = ({
  id,
  label,
  isEnabled,
  canToggle,
  url,
  onToggle,
  onCopy,
  onFocusUrl,
}: Props) => (
  <div className="share-link">
    <label className="share-link__toggle" htmlFor={id}>
      <input id={id} type="checkbox" checked={isEnabled} disabled={!canToggle} onChange={onToggle} />
      <span className="share-link__label">{label}</span>
    </label>
    {isEnabled && url ? (
      <div className="share-link__url">
        <input
          className="input num share-link__input"
          value={url}
          readOnly
          aria-label={`${label} 주소`}
          onFocus={onFocusUrl}
        />
        <button type="button" className="btn btn--sm" onClick={onCopy}>
          <IconView name={IconName.LINK} size={11} />
          복사
        </button>
      </div>
    ) : null}
  </div>
);
