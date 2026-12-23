/** The codes a merchant pastes into their own website. Pure. */

export type EmbedKind = 'popup' | 'inline' | 'link';
export type EmbedOptions = { url: string; kind: EmbedKind; text: string; color: string };

const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const safeColor = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : '#0f3b33');
export const buttonText = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Buy now';

/** Black or white, whichever is easier to read on the button. */
export function inkOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(safeColor(color).slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#111111' : '#ffffff';
}

export function embedHtml({ url, kind, text, color }: EmbedOptions): string {
  const bg = safeColor(color);
  const style = `display:inline-block;padding:14px 28px;border-radius:10px;background:${bg};color:${inkOn(bg)};font-weight:600;text-decoration:none`;
  const link = `<a href="${html(url)}"${kind === 'link' ? '' : ` data-methodepay="${kind}"`} style="${style}">${html(buttonText(text))}</a>`;
  return kind === 'link' ? link : `${link}\n<script async src="${html(new URL(url).origin)}/embed.js"></script>`;
}

/** For the WordPress plugin. Quotes and brackets would end the shortcode early. */
export function embedShortcode({ url, kind, text, color }: EmbedOptions): string {
  const label = buttonText(text).replace(/["[\]<>]/g, '').trim() || 'Buy now';
  return `[methodepay url="${url}" type="${kind}" text="${label}" color="${safeColor(color)}"]`;
}
