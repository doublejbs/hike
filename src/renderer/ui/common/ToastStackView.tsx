import { ToastLevel } from '@renderer/model/ToastLevel';
import { useToastStore } from '@renderer/state/ToastStore';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';

const LEVEL_ICON: Record<ToastLevel, IconName> = {
  [ToastLevel.INFO]: IconName.INFORMATION,
  [ToastLevel.SUCCESS]: IconName.INFORMATION,
  [ToastLevel.WARNING]: IconName.WARNING,
  [ToastLevel.DANGER]: IconName.WARNING,
};

export const ToastStackView = () => {
  const toasts = useToastStore((state) => state.toasts);
  const dismissToast = useToastStore((state) => state.dismissToast);

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.level}`}>
          <IconView name={LEVEL_ICON[toast.level]} size={13} />
          <span className="toast__message">{toast.message}</span>
          <button type="button" className="icon-btn" aria-label="닫기" onClick={() => dismissToast(toast.id)}>
            <IconView name={IconName.CLOSE} size={11} />
          </button>
        </div>
      ))}
    </div>
  );
};
