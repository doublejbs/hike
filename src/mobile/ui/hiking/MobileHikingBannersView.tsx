import type { HikingBanner } from '@mobile/util/HikingDisplay';

interface Props {
  banners: HikingBanner[];
}

/**
 * 경로 이탈·일몰 배너 (진행 카드 위에 겹쳐 보인다).
 * 배너는 종류(kind)로 구분해 거리 문구가 바뀌어도 같은 요소로 남고, 화면 낭독기는 polite로 읽는다(거리 변화마다 끼어들지 않게)
 */
export const MobileHikingBannersView = ({ banners }: Props) => (
  <div className="m-hiking-banners" role="status" aria-live="polite">
    {banners.map((banner) => (
      <p key={banner.kind} className={`m-hiking-banner m-hiking-banner--${banner.tone}`}>
        {banner.text}
      </p>
    ))}
  </div>
);
