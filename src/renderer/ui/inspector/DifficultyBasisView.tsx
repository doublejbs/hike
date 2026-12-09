import type { DifficultyBasisDisplay } from '@renderer/util/SlopeDisplay';
import { DIFFICULTY_BASIS_TITLE } from '@renderer/util/SlopeDisplay';

interface Props {
  basis: DifficultyBasisDisplay;
}

/** 난이도 근거 (F29-E): 부담 지수 식, 등산로 등급 하한, 결정 요인, 다음 등급까지 */
export const DifficultyBasisView = ({ basis }: Props) => (
  <div className="slope-block">
    <div className="slope-block__title caps faint">{DIFFICULTY_BASIS_TITLE}</div>
    <ul className="slope-basis">
      <li className="num">{basis.effort}</li>
      {basis.sacScale ? <li className="num">{basis.sacScale}</li> : null}
      <li className="slope-basis__decision">{basis.decision}</li>
      {basis.next ? <li className="faint num">{basis.next}</li> : null}
    </ul>
  </div>
);
