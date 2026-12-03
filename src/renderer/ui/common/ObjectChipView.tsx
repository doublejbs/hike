import type { CSSProperties } from 'react';
import { OBJECT_TYPE_META } from '@renderer/data/ObjectCatalog';
import type { ObjectType } from '@renderer/model/ObjectType';
import { IconView } from '@renderer/ui/icon/IconView';

interface Props {
  type: ObjectType;
  isCompact?: boolean;
}

/** 객체 타입 칩: 타입 색을 옅게 깐 사각 칩 + 아이콘 */
export const ObjectChipView = ({ type, isCompact = false }: Props) => {
  const meta = OBJECT_TYPE_META[type];
  const style = { '--chip-color': meta.color } as CSSProperties;

  return (
    <span className={`object-chip${isCompact ? ' object-chip--compact' : ''}`} style={style}>
      <IconView name={meta.icon} size={11} />
      {isCompact ? null : <span>{meta.label}</span>}
    </span>
  );
};
