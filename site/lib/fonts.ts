/* Canvas text can't use var(); next/font hashes its family names, so read them
   off <html> (where app/layout.tsx puts the variables). Falls back to system
   faces on the server or before the variables exist. */
function family(cssVar: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim();
  return v ? `${v}, ${fallback}` : fallback;
}

export const UI_FAMILY = family('--font-geist-sans', 'system-ui, -apple-system, "Segoe UI", sans-serif');
export const READ_FAMILY = family('--font-newsreader', 'Georgia, "Times New Roman", serif');
export const DISPLAY_FAMILY = READ_FAMILY;
export const MONO_FAMILY = family('--font-geist-mono', 'ui-monospace, "SF Mono", Menlo, Consolas, monospace');

/** Ask the browser to fetch the faces now so a canvas drawn after this uses them. */
export function warmFonts(): void {
  if (typeof document === 'undefined' || !document.fonts) return;
  for (const f of [UI_FAMILY, READ_FAMILY, MONO_FAMILY]) {
    void document.fonts.load(`500 16px ${f}`, 'Aa0').catch(() => undefined);
  }
}
