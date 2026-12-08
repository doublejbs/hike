import type { ReactNode } from 'react';
import { BrandMarkView } from '@renderer/ui/shell/BrandMarkView';

interface Props {
  title: string;
  subtitle?: ReactNode;
  /** 카드 폭을 넓힌다 (설정 안내) */
  isWide?: boolean;
  children?: ReactNode;
}

/** 로그인 전 화면 공통 틀: 창 드래그 영역 + 가운데 카드 */
export const AccountScreenView = ({ title, subtitle, isWide = false, children }: Props) => (
  <div className="account-screen">
    <div className="account-screen__drag" aria-hidden="true" />
    <main className={`account-card${isWide ? ' account-card--wide' : ''}`}>
      <div className="account-card__brand">
        <BrandMarkView />
        <span className="account-card__name">TRAIL STUDIO</span>
      </div>
      <h1 className="account-card__title">{title}</h1>
      {subtitle ? <p className="account-card__subtitle">{subtitle}</p> : null}
      {children}
    </main>
  </div>
);
