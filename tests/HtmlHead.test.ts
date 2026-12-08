import { describe, expect, it } from 'vitest';
import { insertAfterCharsetMeta, insertBeforeHeadClose } from '@shared/web/HtmlHead';

const SOURCE_HTML = [
  '<!doctype html>',
  '<html lang="ko">',
  '  <head>',
  '    <meta charset="UTF-8" />',
  '    <title>Trail Studio</title>',
  '  </head>',
  '  <body><script type="module" src="./a.js"></script></body>',
  '</html>',
].join('\n');

const CSP_META = '<meta http-equiv="Content-Security-Policy" content="default-src &#39;self&#39;" />';

describe('웹 index.html head 끼워 넣기 (F20)', () => {
  it('CSP는 charset meta 바로 뒤에 들어가 charset이 head 맨 앞에 남는다', () => {
    const html = insertAfterCharsetMeta(SOURCE_HTML, CSP_META);
    const charsetIndex = html.indexOf('<meta charset="UTF-8" />');
    const cspIndex = html.indexOf(CSP_META);

    expect(charsetIndex).toBeGreaterThan(-1);
    expect(charsetIndex).toBeLessThan(100);
    expect(cspIndex).toBeGreaterThan(charsetIndex);
    expect(cspIndex).toBeLessThan(html.indexOf('<title>'));
    expect(html).toContain(`<meta charset="UTF-8" />\n    ${CSP_META}\n    <title>`);
  });

  it('charset meta가 없으면 <head> 바로 뒤에 넣는다', () => {
    const html = insertAfterCharsetMeta('<html><head><title>x</title></head></html>', CSP_META);

    expect(html).toBe(`<html><head>\n    ${CSP_META}<title>x</title></head></html>`);
  });

  it('head 끝에는 </head> 바로 앞에 줄마다 들여 써 넣는다', () => {
    const html = insertBeforeHeadClose(SOURCE_HTML, '<a />\n<b />');

    expect(html).toContain('    <title>Trail Studio</title>\n    <a />\n    <b />\n  </head>');
  });

  it('태그 값의 $& 등은 치환 패턴으로 해석하지 않는다', () => {
    expect(insertAfterCharsetMeta(SOURCE_HTML, '<meta content="$&$1" />')).toContain(
      '<meta content="$&$1" />',
    );
    expect(insertBeforeHeadClose(SOURCE_HTML, '<meta content="$&" />')).toContain('<meta content="$&" />');
  });
});
