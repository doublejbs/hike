import type { ReactNode } from 'react';

interface Props {
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
}

/** 패널 상단 헤더 바: 제목 + 보조 정보 + 컴팩트 아이콘 버튼 */
export const PanelHeaderView = ({ title, meta, actions }: Props) => (
  <header className="panel-header">
    <h2 className="panel-header__title caps">{title}</h2>
    {meta ? <span className="panel-header__meta">{meta}</span> : null}
    {actions ? <div className="panel-header__actions">{actions}</div> : null}
  </header>
);
