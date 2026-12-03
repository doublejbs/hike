import type { CSSProperties } from 'react';
import type { IconName } from './IconName';
import { ICON_PATHS } from './IconPaths';

interface Props {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
  title?: string;
}

/** 인라인 SVG 아이콘. 색은 currentColor를 따른다 */
export const IconView = ({ name, size = 14, className, style, title }: Props) => (
  <svg
    className={className}
    style={style}
    width={size}
    height={size}
    viewBox="0 0 16 16"
    aria-hidden={title ? undefined : true}
    role={title ? 'img' : undefined}
  >
    {title ? <title>{title}</title> : null}
    {ICON_PATHS[name].map((stroke) => (
      <path
        key={stroke.d}
        d={stroke.d}
        fill={stroke.fill ? 'currentColor' : 'none'}
        stroke={stroke.fill ? 'none' : 'currentColor'}
        strokeWidth={1.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ))}
  </svg>
);
