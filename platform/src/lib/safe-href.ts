/**
 * A link a store typed in, or null when it is not an ordinary web link.
 * `javascript:` in a link runs as the person who clicks it.
 */
export function safeHref(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  try {
    // Parsed the way a browser does, so tabs and odd capitals do not hide the scheme.
    const { protocol } = new URL(value, 'https://relative.invalid');
    return protocol === 'https:' || protocol === 'http:' ? value : null;
  } catch {
    return null;
  }
}
