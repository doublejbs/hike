import type { HtmlTagName } from './HtmlTagName';

/** index.html head에 넣는 빈 태그(meta·link) 하나 */
export interface HtmlTag {
  tag: HtmlTagName;
  attrs: Record<string, string>;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '"': '&quot;',
  "'": '&#39;',
  '<': '&lt;',
  '>': '&gt;',
};

const CHARSET_META_PATTERN = /<meta\s+charset\s*=\s*["']?[^"'\s>]+["']?\s*\/?>/i;
const HEAD_OPEN_PATTERN = /<head(\s[^>]*)?>/i;
const HEAD_CLOSE_PATTERN = /\s*<\/head>/i;
const HEAD_INDENT = '    ';

const escapeHtmlAttribute = (value: string): string =>
  value.replace(/[&"'<>]/g, (char) => HTML_ESCAPES[char] ?? char);

const indentLines = (html: string): string => html.replace(/^/gm, HEAD_INDENT);

/** 태그를 한 줄에 하나씩 HTML로 그린다. 속성 값은 이스케이프한다 */
export const renderHtmlTags = (tags: HtmlTag[]): string =>
  tags
    .map(({ tag, attrs }) => {
      const serialized = Object.entries(attrs)
        .map(([key, value]) => `${key}="${escapeHtmlAttribute(value)}"`)
        .join(' ');

      return `<${tag} ${serialized} />`;
    })
    .join('\n');

/**
 * `<meta charset>` 바로 뒤에 넣는다 (charset 선언이 문서 앞 1024바이트 안에 오도록 CSP 등을 그 뒤에 둔다).
 * charset meta가 없으면 `<head>` 바로 뒤, head도 없으면 문서 맨 앞에 넣는다.
 * 치환 문자열 대신 함수를 써서 태그 값의 `$&` 등이 치환 패턴으로 해석되지 않게 한다
 */
export const insertAfterCharsetMeta = (html: string, tagsHtml: string): string => {
  const insertion = `\n${indentLines(tagsHtml)}`;

  if (CHARSET_META_PATTERN.test(html)) {
    return html.replace(CHARSET_META_PATTERN, (match) => `${match}${insertion}`);
  }

  if (HEAD_OPEN_PATTERN.test(html)) {
    return html.replace(HEAD_OPEN_PATTERN, (match) => `${match}${insertion}`);
  }

  return `${tagsHtml}\n${html}`;
};

/** `</head>` 바로 앞에 넣는다. head가 없으면 문서를 그대로 둔다 */
export const insertBeforeHeadClose = (html: string, tagsHtml: string): string =>
  html.replace(HEAD_CLOSE_PATTERN, () => `\n${indentLines(tagsHtml)}\n  </head>`);
