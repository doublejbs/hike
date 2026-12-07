import type { DataAttribution } from '@renderer/model/DataAttribution';
import { formatDataAttributionActionLabel } from '@renderer/model/DataAttribution';
import { MobileSettingsGroupView } from './MobileSettingsGroupView';

interface Props {
  attributions: readonly DataAttribution[];
  onOpenAttribution: (attribution: DataAttribution) => Promise<void>;
}

/** 설정 — 데이터 출처 (F16 목록 재사용) */
export const MobileAttributionGroupView = ({ attributions, onOpenAttribution }: Props) => (
  <MobileSettingsGroupView id="m-settings-attribution" title="데이터 출처">
    {attributions.map((attribution) => (
      <button
        key={attribution.key}
        type="button"
        className="m-row m-row--link"
        aria-label={formatDataAttributionActionLabel(attribution)}
        onClick={() => void onOpenAttribution(attribution)}
      >
        {attribution.label}
      </button>
    ))}
  </MobileSettingsGroupView>
);
