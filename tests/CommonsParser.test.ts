import { describe, expect, it } from 'vitest';
import { parseCommonsResponse, stripHtml } from '@shared/domain/photo/CommonsParser';

const makePage = (overrides: Record<string, unknown> = {}) => ({
  pageid: 9386913,
  title: 'File:Seoul from Bukhansan.jpg',
  coordinates: [{ lat: 37.63149167, lon: 126.97492667, primary: true, globe: 'earth' }],
  imageinfo: [
    {
      width: 3872,
      height: 2592,
      mime: 'image/jpeg',
      thumburl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f1/Seoul_from_Bukhansan.jpg/960px-Seoul_from_Bukhansan.jpg',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Seoul_from_Bukhansan.jpg',
      extmetadata: {
        ImageDescription: { value: '<p>Seoul from <b>Bukhansan</b> &amp; beyond</p>' },
        DateTimeOriginal: { value: '2009-10-11 14:43:29' },
        Artist: { value: '<a rel="nofollow" href="https://www.flickr.com/photos/1">Jane  Doe</a>' },
        LicenseShortName: { value: 'CC BY 2.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by/2.0' },
      },
    },
  ],
  ...overrides,
});

const readLicenseUrl = (licenseUrl: string) => {
  const page = makePage();
  const info = page.imageinfo[0] as Record<string, unknown>;
  const metadata = { ...(info.extmetadata as Record<string, unknown>), LicenseUrl: { value: licenseUrl } };
  const [photo] = parseCommonsResponse({ query: { pages: [{ ...page, imageinfo: [{ ...info, extmetadata: metadata }] }] } });

  return photo?.licenseUrl;
};

const readThumbnailUrl = (thumbnailUrl: string) => {
  const page = makePage();
  const info = page.imageinfo[0] as Record<string, unknown>;
  const [photo] = parseCommonsResponse({ query: { pages: [{ ...page, imageinfo: [{ ...info, thumburl: thumbnailUrl }] }] } });

  return photo?.thumbnailUrl;
};

describe('CommonsParser', () => {
  it('HTML 태그와 엔티티를 제거하고 공백을 정리한다', () => {
    expect(stripHtml('<a href="x">Jane  Doe</a>')).toBe('Jane Doe');
    expect(stripHtml('<p>A &amp; B &lt;C&gt; &quot;D&quot; &#39;E&#39;</p>\n<br/> F')).toBe('A & B <C> "D" \'E\' F');
    expect(stripHtml('')).toBe('');
  });

  it('페이지를 Photo로 변환한다', () => {
    const photos = parseCommonsResponse({ query: { pages: [makePage()] } });

    expect(photos).toEqual([
      {
        id: 'commons/9386913',
        title: 'Seoul from Bukhansan',
        point: { lng: 126.97492667, lat: 37.63149167 },
        thumbnailUrl:
          'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f1/Seoul_from_Bukhansan.jpg/960px-Seoul_from_Bukhansan.jpg',
        width: 3872,
        height: 2592,
        pageUrl: 'https://commons.wikimedia.org/wiki/File:Seoul_from_Bukhansan.jpg',
        author: 'Jane Doe',
        license: 'CC BY 2.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
        description: 'Seoul from Bukhansan & beyond',
        takenAt: '2009-10-11 14:43:29',
      },
    ]);
  });

  it('메타데이터가 없으면 저작자·라이선스는 빈 문자열, 선택 필드는 생략한다', () => {
    const page = makePage();
    const info = { ...(page.imageinfo[0] as Record<string, unknown>) };

    delete info.extmetadata;

    const [photo] = parseCommonsResponse({ query: { pages: [{ ...page, imageinfo: [info] }] } });

    expect(photo?.author).toBe('');
    expect(photo?.license).toBe('');
    expect(photo).not.toHaveProperty('licenseUrl');
    expect(photo).not.toHaveProperty('description');
    expect(photo).not.toHaveProperty('takenAt');
  });

  it('좌표·imageinfo·썸네일이 없거나 이미지가 아니거나 허용되지 않은 호스트면 제외한다', () => {
    const base = makePage();
    const info = base.imageinfo[0] as Record<string, unknown>;
    const pages = [
      makePage({ pageid: 1, coordinates: undefined }),
      makePage({ pageid: 2, imageinfo: undefined }),
      makePage({ pageid: 3, imageinfo: [{ ...info, thumburl: undefined }] }),
      makePage({ pageid: 4, imageinfo: [{ ...info, mime: 'application/pdf' }] }),
      makePage({ pageid: 5, imageinfo: [{ ...info, mime: 'image/svg+xml' }] }),
      makePage({ pageid: 6, imageinfo: [{ ...info, thumburl: 'https://evil.example.com/a.jpg' }] }),
      makePage({ pageid: 7, imageinfo: [{ ...info, thumburl: 'http://upload.wikimedia.org/a.jpg' }] }),
      makePage({ pageid: 8, coordinates: [{ lat: 37, lon: 127, globe: 'moon' }] }),
      makePage({ pageid: 9, imageinfo: [{ ...info, thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a.jpg' }] }),
      makePage({ pageid: 10, imageinfo: [{ ...info, descriptionurl: 'https://evil.example.com/wiki/File:x.jpg' }] }),
    ];

    expect(parseCommonsResponse({ query: { pages } }).map((photo) => photo.id)).toEqual(['commons/9']);
  });

  it('라이선스 URL은 허용 호스트만 남기고 http는 https로 올린다', () => {

    expect(readLicenseUrl('https://www.gnu.org/licenses/fdl-1.3.html')).toBe('https://www.gnu.org/licenses/fdl-1.3.html');
    expect(readLicenseUrl('https://creativecommons.org/licenses/by-sa/4.0')).toBe(
      'https://creativecommons.org/licenses/by-sa/4.0',
    );
    expect(readLicenseUrl('http://creativecommons.org/licenses/by-sa/3.0')).toBe(
      'https://creativecommons.org/licenses/by-sa/3.0',
    );
    expect(readLicenseUrl('http://www.gnu.org/copyleft/fdl.html')).toBe('https://www.gnu.org/copyleft/fdl.html');
    expect(readLicenseUrl('https://evil.example.com/licenses/by/2.0')).toBeUndefined();
    expect(readLicenseUrl('https://creativecommons.org.evil.example.com/x')).toBeUndefined();
    expect(readLicenseUrl('http://evil.example.com/x')).toBeUndefined();
    expect(readLicenseUrl('javascript:alert(1)')).toBeUndefined();
    expect(readLicenseUrl('not a url')).toBeUndefined();
    expect(readLicenseUrl('https://creativecommons.org')).toBeUndefined();
  });

  it('라이선스 URL은 실제 URL 파싱으로 호스트·포트·사용자 정보를 검사한다', () => {
    const uppercase = readLicenseUrl('https://CreativeCommons.org/licenses/by/4.0/');

    expect(readLicenseUrl('https://creativecommons.org@evil.example.com/x')).toBeUndefined();
    expect(readLicenseUrl('https://creativecommons.org:8443/licenses/by/4.0')).toBeUndefined();
    expect(readLicenseUrl('https://creativecommons.org\\@evil.example.com/')).toBeUndefined();
    expect(readLicenseUrl('https://creativecommons.org/licenses/by/4.0\t/')).toBeUndefined();
    expect(readLicenseUrl('https://creativecommons.org./x')).toBeUndefined();
    expect(uppercase).toBeDefined();
    expect(new URL(uppercase ?? '').hostname).toBe('creativecommons.org');
  });

  it('썸네일 URL도 같은 검사로 사용자 정보·포트·제어 문자를 막는다', () => {
    expect(readThumbnailUrl('https://upload.wikimedia.org/a.jpg')).toBe('https://upload.wikimedia.org/a.jpg');
    expect(readThumbnailUrl('https://upload.wikimedia.org@evil.example.com/a.jpg')).toBeUndefined();
    expect(readThumbnailUrl('https://upload.wikimedia.org:8443/a.jpg')).toBeUndefined();
    expect(readThumbnailUrl('https://upload.wikimedia.org/a\t.jpg')).toBeUndefined();
    expect(readThumbnailUrl('https://upload.wikimedia.org./a.jpg')).toBeUndefined();
  });

  it('같은 pageid가 여러 번 나오면 한 번만 남긴다', () => {
    const photos = parseCommonsResponse({ query: { pages: [makePage(), makePage()] } });

    expect(photos).toHaveLength(1);
  });

  it('형식이 잘못된 응답은 빈 배열이다', () => {
    expect(parseCommonsResponse(null)).toEqual([]);
    expect(parseCommonsResponse({})).toEqual([]);
    expect(parseCommonsResponse({ query: { pages: 'x' } })).toEqual([]);
  });
});
