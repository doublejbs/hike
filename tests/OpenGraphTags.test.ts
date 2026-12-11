import { describe, expect, it } from 'vitest';
import { HtmlTagName } from '@shared/web/HtmlTagName';
import type { HtmlTag } from '@shared/web/HtmlHead';
import { renderHtmlTags } from '@shared/web/HtmlHead';
import {
  buildOpenGraphTags,
  OG_IMAGE_FILE_NAME,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  SITE_DESCRIPTION,
  SITE_TITLE,
} from '@shared/web/OpenGraphTags';

/** name·property·rel 값으로 태그를 찾는다 */
const findTag = (tags: HtmlTag[], key: string): HtmlTag | undefined =>
  tags.find((tag) => tag.attrs.property === key || tag.attrs.name === key || tag.attrs.rel === key);

const readValue = (tags: HtmlTag[], key: string): string | undefined => {
  const tag = findTag(tags, key);

  if (tag === undefined) {
    return undefined;
  }

  return tag.tag === HtmlTagName.LINK ? tag.attrs.href : tag.attrs.content;
};

const SITE_URL_KEYS = [
  'canonical',
  'og:url',
  'og:image',
  'og:image:secure_url',
  'og:image:type',
  'og:image:width',
  'og:image:height',
  'og:image:alt',
  'twitter:image',
  'twitter:image:alt',
];

const ALWAYS_KEYS = [
  'description',
  'og:type',
  'og:site_name',
  'og:title',
  'og:description',
  'og:locale',
  'twitter:card',
  'twitter:title',
  'twitter:description',
  'icon',
  'apple-touch-icon',
];

describe('공유 미리보기 태그 (F20)', () => {
  it('문구는 스펙의 제목·설명이다', () => {
    expect(SITE_TITLE).toBe('Trail Studio | 3D 등산 계획');
    expect(SITE_DESCRIPTION).toBe(
      '실제 위성영상과 지형 위에서 산을 미리 올라 보고 경로, 고도, 날씨, 일몰 시각까지 한 번에 계획하세요.',
    );
    expect(OG_IMAGE_FILE_NAME).toBe('OgImage.png');
    expect(OG_IMAGE_WIDTH).toBe(1200);
    expect(OG_IMAGE_HEIGHT).toBe(630);
  });

  it('올바른 기준 주소면 모든 태그를 절대 주소로 만든다', () => {
    const { tags, hasSiteUrl } = buildOpenGraphTags('https://ridgeline.example.app');

    expect(hasSiteUrl).toBe(true);

    for (const key of [...SITE_URL_KEYS, ...ALWAYS_KEYS]) {
      expect(findTag(tags, key), key).toBeDefined();
    }

    expect(readValue(tags, 'canonical')).toBe('https://ridgeline.example.app/');
    expect(readValue(tags, 'og:url')).toBe('https://ridgeline.example.app/');
    expect(readValue(tags, 'og:image')).toBe('https://ridgeline.example.app/OgImage.png');
    expect(readValue(tags, 'og:image:secure_url')).toBe('https://ridgeline.example.app/OgImage.png');
    expect(readValue(tags, 'twitter:image')).toBe('https://ridgeline.example.app/OgImage.png');
  });

  it('경로가 있는 기준 주소면 그 아래 주소를 쓴다', () => {
    const { tags } = buildOpenGraphTags('https://example.app/ridgeline');

    expect(readValue(tags, 'og:url')).toBe('https://example.app/ridgeline/');
    expect(readValue(tags, 'canonical')).toBe('https://example.app/ridgeline/');
    expect(readValue(tags, 'og:image')).toBe('https://example.app/ridgeline/OgImage.png');
  });

  it('고정 값: 종류·사이트 이름·로캘·이미지 형식과 크기·카드', () => {
    const { tags } = buildOpenGraphTags('https://ridgeline.example.app/');

    expect(readValue(tags, 'og:type')).toBe('website');
    expect(readValue(tags, 'og:site_name')).toBe('Trail Studio');
    expect(readValue(tags, 'og:locale')).toBe('ko_KR');
    expect(readValue(tags, 'og:image:type')).toBe('image/png');
    expect(readValue(tags, 'og:image:width')).toBe('1200');
    expect(readValue(tags, 'og:image:height')).toBe('630');
    expect(readValue(tags, 'twitter:card')).toBe('summary_large_image');

    for (const key of ['og:title', 'twitter:title']) {
      expect(readValue(tags, key)).toBe(SITE_TITLE);
    }

    for (const key of ['description', 'og:description', 'twitter:description']) {
      expect(readValue(tags, key)).toBe(SITE_DESCRIPTION);
    }

    expect(readValue(tags, 'og:image:alt')).toBeTruthy();
    expect(readValue(tags, 'twitter:image:alt')).toBe(readValue(tags, 'og:image:alt'));
    expect(findTag(tags, 'icon')?.attrs).toMatchObject({ type: 'image/png', href: './Icon-32.png' });
    expect(findTag(tags, 'apple-touch-icon')?.attrs).toMatchObject({
      sizes: '180x180',
      href: './Icon-180.png',
    });
  });

  it.each([
    ['undefined', undefined],
    ['빈 문자열', ''],
    ['공백', '   '],
    ['http', 'http://ridgeline.example.app'],
    ['사용자 정보', 'https://user:pw@ridgeline.example.app'],
    ['쿼리', 'https://ridgeline.example.app/?x=1'],
    ['해시', 'https://ridgeline.example.app/#x'],
    ['URL 아님', 'ridgeline'],
  ])('%s 기준 주소면 절대 주소·이미지 태그만 빠지고 나머지는 남는다', (_name, value) => {
    const { tags, hasSiteUrl } = buildOpenGraphTags(value);

    expect(hasSiteUrl).toBe(false);

    for (const key of SITE_URL_KEYS) {
      expect(findTag(tags, key), key).toBeUndefined();
    }

    for (const key of ALWAYS_KEYS) {
      expect(findTag(tags, key), key).toBeDefined();
    }
  });

  it('HTML로 그릴 때 속성 값을 이스케이프한다', () => {
    const html = renderHtmlTags([
      { tag: HtmlTagName.META, attrs: { property: 'og:title', content: `A & "B" <C> 'D'` } },
      { tag: HtmlTagName.LINK, attrs: { rel: 'icon', href: './a.png' } },
    ]);

    expect(html).toContain(
      '<meta property="og:title" content="A &amp; &quot;B&quot; &lt;C&gt; &#39;D&#39;" />',
    );
    expect(html).toContain('<link rel="icon" href="./a.png" />');
    expect(html).not.toContain('"B"');
  });

  it('실제 태그 HTML에는 이스케이프되지 않은 따옴표·꺾쇠가 없다', () => {
    const html = renderHtmlTags(buildOpenGraphTags('https://ridgeline.example.app/').tags);

    expect(html).toContain(`<meta property="og:title" content="${SITE_TITLE}" />`);
    expect(html).toContain(
      '<meta property="og:image" content="https://ridgeline.example.app/OgImage.png" />',
    );
    expect(html.split('\n').every((line) => /^<(meta|link) [^<>]* \/>$/.test(line))).toBe(true);
  });
});
