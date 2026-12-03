import type { ToastLevel } from './ToastLevel';

export interface Toast {
  id: number;
  level: ToastLevel;
  message: string;
}
