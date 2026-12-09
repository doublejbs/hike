import { isVisiblePoi } from '@renderer/util/PoiVisibility';
import { SacScale } from '@shared/model/SacScale';
import { TrailKind } from '@shared/model/TrailKind';
import { OBJECT_TYPE_META, SAC_SCALE_META, TRAIL_KIND_META } from '@renderer/data/ObjectCatalog';
import { LayerId } from '@renderer/model/LayerId';
import { ObjectType } from '@renderer/model/ObjectType';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useLayerStore } from '@renderer/state/LayerStore';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { IconView } from '@renderer/ui/icon/IconView';

const LEGEND_SCALES = [SacScale.HIKING, SacScale.MOUNTAIN_HIKING, SacScale.DEMANDING_MOUNTAIN_HIKING, SacScale.ALPINE_HIKING];
const LEGEND_KINDS = [TrailKind.PATH, TrailKind.TRACK, TrailKind.STEPS];

/** 등산로 색 범례 (sac_scale · 길 종류) */
export const TrailLegendView = () => {
  const network = useExploreStore((state) => state.network);
  const photoCount = usePhotoStore((state) => state.photos.length);
  const isPhotoLayerOn = useLayerStore((state) => state.visibility[LayerId.PHOTOS]);
  const photoMeta = OBJECT_TYPE_META[ObjectType.PHOTO];

  if (!network) {
    return null;
  }

  return (
    <div className="map-legend">
      <div className="map-legend__title caps">등산로</div>
      <div className="map-legend__grid">
        {LEGEND_SCALES.map((scale) => (
          <span key={scale} className="map-legend__item">
            <span className="map-legend__swatch" style={{ background: SAC_SCALE_META[scale].color }} />
            <span className="num">{SAC_SCALE_META[scale].code}</span>
            <span className="faint">{SAC_SCALE_META[scale].label}</span>
          </span>
        ))}
        {LEGEND_KINDS.map((kind) => (
          <span key={kind} className="map-legend__item">
            <span className="map-legend__swatch" style={{ background: TRAIL_KIND_META[kind].color }} />
            <span className="faint">{TRAIL_KIND_META[kind].label}</span>
          </span>
        ))}
        <span className="map-legend__item">
          <span className="map-legend__swatch map-legend__swatch--route" />
          <span className="faint">계획 경로</span>
        </span>
        {isPhotoLayerOn && photoCount > 0 ? (
          <span className="map-legend__item">
            <span className="map-legend__badge" style={{ color: photoMeta.color }}>
              <IconView name={photoMeta.icon} size={9} />
            </span>
            <span className="faint">현장 사진</span>
          </span>
        ) : null}
      </div>
      <div className="map-legend__meta num">
        {network.trails.length} WAYS · {network.pois.filter(isVisiblePoi).length} NODES
        {photoCount > 0 ? ` · ${photoCount} PHOTOS` : ''}
      </div>
    </div>
  );
};
