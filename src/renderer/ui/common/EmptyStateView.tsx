import type { ReactNode } from 'react';

interface Props {
  title: string;
  hint?: ReactNode;
}

export const EmptyStateView = ({ title, hint }: Props) => (
  <div className="empty">
    <div className="empty__title">{title}</div>
    {hint ? <div>{hint}</div> : null}
  </div>
);
