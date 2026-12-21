import sanitizeHtml from 'sanitize-html';

/**
 * What a store writes, made safe to show.
 *
 * Checkout pages are served from the same site as the dashboard. A script in
 * one store's product text would run as whoever opens the page, another
 * merchant included, so only formatting gets through.
 */
export function cleanHtml(html: string | null | undefined): string {
  return sanitizeHtml(html ?? '', {
    allowedTags: [
      'p', 'br', 'hr', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'u', 's', 'small', 'sub', 'sup', 'mark',
      'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'code', 'a', 'img', 'figure', 'figcaption',
      'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'details', 'summary',
    ],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height'],
      th: ['colspan', 'rowspan'],
      td: ['colspan', 'rowspan'],
      '*': ['style'],
    },
    // No position, z-index or url(): text cannot be laid over the rest of the page.
    allowedStyles: {
      '*': {
        color: [/^[#a-z0-9(),.%\s-]{1,40}$/i],
        'background-color': [/^[#a-z0-9(),.%\s-]{1,40}$/i],
        'text-align': [/^(left|right|center|justify)$/],
        'font-size': [/^\d{1,3}(\.\d+)?(px|em|rem|%)$/],
        'font-weight': [/^(normal|bold|[1-9]00)$/],
        'font-style': [/^(normal|italic)$/],
        'text-decoration': [/^(none|underline|line-through)$/],
      },
    },
    allowedSchemes: ['https', 'http', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['https', 'http'] },
    transformTags: { a: sanitizeHtml.simpleTransform('a', { rel: 'noreferrer noopener' }) },
  });
}

/** Store CSS stays CSS: it cannot close its own tag and open a script. */
export function cleanCss(css: string): string {
  return css.replace(/<(?=[/!a-z])/gi, '\\3c ');
}
