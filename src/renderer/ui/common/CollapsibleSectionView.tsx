import type { ReactNode } from 'react';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';

interface Props {
  id: string;
  title: string;
  count?: number;
  isOpen: boolean;
  onToggle: () => void;
  actions?: ReactNode;
  /** 섹션 루트에 덧붙일 수정자 클래스 */
  className?: string;
  children: ReactNode;
}

export const CollapsibleSectionView = ({ id, title, count, isOpen, onToggle, actions, className, children }: Props) => (
  <section className={`section${isOpen ? ' section--open' : ''}${className ? ` ${className}` : ''}`} id={id}>
    <div className="section__header">
      <button
        type="button"
        className="section__toggle"
        aria-expanded={isOpen}
        aria-controls={`${id}-body`}
        onClick={onToggle}
      >
        <IconView name={isOpen ? IconName.CHEVRON_DOWN : IconName.CHEVRON_RIGHT} size={12} />
        <span className="caps">{title}</span>
        {count !== undefined ? <span className="section__count num">{count}</span> : null}
      </button>
      {actions ? <div className="section__actions">{actions}</div> : null}
    </div>
    {isOpen ? (
      <div className="section__body" id={`${id}-body`}>
        {children}
      </div>
    ) : null}
  </section>
);
