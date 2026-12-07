import type { ReactNode } from 'react';

interface Props {
  /** 제목 요소 id (aria-labelledby) */
  id: string;
  title: string;
  children: ReactNode;
}

/** 설정 탭의 묶음 하나: 제목 + 카드 */
export const MobileSettingsGroupView = ({ id, title, children }: Props) => (
  <section className="m-group" aria-labelledby={id}>
    <h2 className="m-group__title" id={id}>
      {title}
    </h2>
    <div className="m-group__card">{children}</div>
  </section>
);
