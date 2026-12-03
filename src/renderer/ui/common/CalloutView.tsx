import type { ReactNode } from 'react';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { ToastLevel } from '@renderer/model/ToastLevel';

interface Props {
  level?: ToastLevel;
  title?: string;
  children: ReactNode;
}

const LEVEL_CLASS: Record<ToastLevel, string> = {
  [ToastLevel.INFO]: '',
  [ToastLevel.SUCCESS]: '',
  [ToastLevel.WARNING]: ' callout--warning',
  [ToastLevel.DANGER]: ' callout--danger',
};

export const CalloutView = ({ level = ToastLevel.INFO, title, children }: Props) => (
  <div className={`callout${LEVEL_CLASS[level]}`} role={level === ToastLevel.DANGER ? 'alert' : undefined}>
    <IconView name={level === ToastLevel.INFO ? IconName.INFORMATION : IconName.WARNING} size={13} />
    <div>
      {title ? <div className="callout__title">{title}</div> : null}
      <div>{children}</div>
    </div>
  </div>
);
