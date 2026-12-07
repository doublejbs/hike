import { MobileSettingsGroupView } from './MobileSettingsGroupView';

interface Props {
  appVersion: string;
}

/** 설정 — 앱 정보 (버전) */
export const MobileAppInfoGroupView = ({ appVersion }: Props) => (
  <MobileSettingsGroupView id="m-settings-app" title="앱 정보">
    <div className="m-row m-row--static m-row--split">
      <span className="m-row__primary">버전</span>
      <span className="m-row__secondary num">{appVersion}</span>
    </div>
  </MobileSettingsGroupView>
);
