import { ObjectChipView } from '@renderer/ui/common/ObjectChipView';
import type { ObjectLink, ObjectLinkGroup } from '@renderer/service/ObjectModel';
import { LinkThumbnailView } from './LinkThumbnailView';

interface Props {
  groups: ObjectLinkGroup[];
  onSelect: (link: ObjectLink) => void;
}

/** 연결 객체(Links) 목록. 그룹별로 거리순. 안내 문구가 있는 그룹은 비어도 보여준다 */
export const ObjectLinksView = ({ groups, onSelect }: Props) => {
  const visibleGroups = groups.filter((group) => group.links.length > 0 || group.emptyText);

  if (visibleGroups.length === 0) {
    return (
      <div className="faint inspector-note">연결된 객체가 없습니다. 등산로 데이터가 로드되면 표시됩니다.</div>
    );
  }

  return (
    <div className="links">
      {visibleGroups.map((group) => (
        <div key={group.title} className="links__group">
          <div className="links__title">
            <span>{group.title}</span>
            <span className="num faint">{group.links.length}</span>
          </div>
          {group.links.length === 0 ? (
            <div className="links__empty faint">{group.emptyText}</div>
          ) : (
            <ul className="list">
              {group.links.map((link) => (
                <li key={`${link.ref.type}:${link.ref.id}`}>
                  <button
                    type="button"
                    className={`link-row${link.thumbnailUrl ? ' link-row--media' : ''}`}
                    onClick={() => onSelect(link)}
                  >
                    {link.thumbnailUrl ? (
                      <LinkThumbnailView url={link.thumbnailUrl} />
                    ) : (
                      <ObjectChipView type={link.ref.type} isCompact />
                    )}
                    <span className="link-row__text">
                      <span className="link-row__label">{link.label}</span>
                      {link.caption ? <span className="link-row__caption">{link.caption}</span> : null}
                    </span>
                    <span className="link-row__detail num">{link.detail}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
};
