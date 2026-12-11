import { resolvePublicSiteBase } from '../validation/PublicSiteUrl';
import type { HtmlTag } from './HtmlHead';
import { HtmlTagName } from './HtmlTagName';

/** 공유 미리보기 제목 (og:title·twitter:title이 함께 쓴다. 문서 <title>은 "Trail Studio" 그대로 둔다) */
export const SITE_TITLE = 'Trail Studio | 3D 등산 계획';
/** 공유 미리보기 설명 (description·og:description·twitter:description이 함께 쓴다) */
export const SITE_DESCRIPTION =
  '실제 위성영상과 지형 위에서 산을 미리 올라 보고 경로, 고도, 날씨, 일몰 시각까지 한 번에 계획하세요.';
export const SITE_NAME = 'Trail Studio';
export const SITE_LOCALE = 'ko_KR';
/** 웹 빌드 루트(dist-web/)에 복사되는 미리보기 이미지 (src/web/public/OgImage.png) */
export const OG_IMAGE_FILE_NAME = 'OgImage.png';
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
export const OG_IMAGE_TYPE = 'image/png';
export const OG_IMAGE_ALT = 'Trail Studio 앱 아이콘과 3D 등산 계획 소개 문구가 담긴 이미지';
/** 파비콘·홈 화면 아이콘 (src/web/public, 페이지 기준 상대 주소) */
export const FAVICON_FILE_NAME = 'Icon-32.png';
export const APPLE_TOUCH_ICON_FILE_NAME = 'Icon-180.png';

const OG_TYPE = 'website';
const TWITTER_CARD = 'summary_large_image';
const APPLE_TOUCH_ICON_SIZE = '180x180';

export interface OpenGraphTagSet {
  tags: HtmlTag[];
  /** 기준 주소가 올바라 이미지·절대 주소 태그(canonical·og:url·og:image*·twitter:image*)를 넣었는지 */
  hasSiteUrl: boolean;
}

const createNameMeta = (name: string, content: string): HtmlTag => ({
  tag: HtmlTagName.META,
  attrs: { name, content },
});

const createPropertyMeta = (property: string, content: string): HtmlTag => ({
  tag: HtmlTagName.META,
  attrs: { property, content },
});

const createLinkTag = (attrs: Record<string, string>): HtmlTag => ({ tag: HtmlTagName.LINK, attrs });

/** 경로 끝의 index.html (페이지 경로를 디렉터리로 맞출 때 뗀다) */
const INDEX_FILE_PATTERN = /index\.html$/;

/**
 * Vite가 넘기는 HTML 경로(`/index.html`, `/about/index.html`)를 사이트 기준 주소 아래 페이지 경로(``, `about/`)로 바꾼다.
 * 앞 슬래시와 끝의 index.html을 뗀다 (F21 — 앱 페이지와 소개 페이지)
 */
export const toSitePagePath = (htmlPath: string): string =>
  htmlPath.replace(/^\/+/, '').replace(INDEX_FILE_PATTERN, '');

/** 페이지 경로(`about/`)에서 사이트 루트 공개 파일까지의 상대 접두사(`../`). 루트 페이지면 `./` */
const toRootRelativePrefix = (pagePath: string): string => {
  const depth = pagePath.split('/').filter((segment) => segment !== '').length;

  return depth === 0 ? './' : '../'.repeat(depth);
};

/** 기준 주소와 관계없이 항상 넣는 태그. 아이콘은 사이트 루트 파일을 페이지 기준 상대 주소로 가리킨다 */
const buildBaseTags = (rootPrefix: string): HtmlTag[] => [
  createNameMeta('description', SITE_DESCRIPTION),
  createPropertyMeta('og:type', OG_TYPE),
  createPropertyMeta('og:site_name', SITE_NAME),
  createPropertyMeta('og:title', SITE_TITLE),
  createPropertyMeta('og:description', SITE_DESCRIPTION),
  createPropertyMeta('og:locale', SITE_LOCALE),
  createNameMeta('twitter:card', TWITTER_CARD),
  createNameMeta('twitter:title', SITE_TITLE),
  createNameMeta('twitter:description', SITE_DESCRIPTION),
  createLinkTag({ rel: 'icon', type: OG_IMAGE_TYPE, href: `${rootPrefix}${FAVICON_FILE_NAME}` }),
  createLinkTag({
    rel: 'apple-touch-icon',
    sizes: APPLE_TOUCH_ICON_SIZE,
    href: `${rootPrefix}${APPLE_TOUCH_ICON_FILE_NAME}`,
  }),
];

/** 카카오톡 등 스크래퍼가 요구하는 절대 https 주소 태그와, 이미지가 있어야 뜻이 있는 이미지 하위 태그 */
const buildAbsoluteUrlTags = (base: string, pagePath: string): HtmlTag[] => {
  const imageUrl = `${base}${OG_IMAGE_FILE_NAME}`;
  const pageUrl = `${base}${pagePath}`;

  return [
    createLinkTag({ rel: 'canonical', href: pageUrl }),
    createPropertyMeta('og:url', pageUrl),
    createPropertyMeta('og:image', imageUrl),
    createPropertyMeta('og:image:secure_url', imageUrl),
    createPropertyMeta('og:image:type', OG_IMAGE_TYPE),
    createPropertyMeta('og:image:width', String(OG_IMAGE_WIDTH)),
    createPropertyMeta('og:image:height', String(OG_IMAGE_HEIGHT)),
    createPropertyMeta('og:image:alt', OG_IMAGE_ALT),
    createNameMeta('twitter:image', imageUrl),
    createNameMeta('twitter:image:alt', OG_IMAGE_ALT),
  ];
};

/**
 * 웹 HTML head에 넣을 공유 미리보기 태그 (F20).
 * siteUrl(VITE_PUBLIC_SITE_URL)이 resolvePublicSiteBase 규칙을 통과할 때만 절대 주소·이미지 태그를 더한다.
 * pagePath는 사이트 기준 주소 아래 페이지 경로(앱 ``, 소개 `about/` — F21): canonical·og:url이 그 페이지를 가리키고,
 * 아이콘 상대 주소가 사이트 루트 파일을 가리키도록 맞춘다. 미리보기 이미지는 두 페이지가 같다.
 */
export const buildOpenGraphTags = (siteUrl: unknown, pagePath = ''): OpenGraphTagSet => {
  const base = resolvePublicSiteBase(siteUrl);
  const baseTags = buildBaseTags(toRootRelativePrefix(pagePath));

  if (base === null) {
    return { tags: baseTags, hasSiteUrl: false };
  }

  return { tags: [...buildAbsoluteUrlTags(base, pagePath), ...baseTags], hasSiteUrl: true };
};
