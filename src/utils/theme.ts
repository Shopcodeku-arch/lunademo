/**
 * Pengelola tema gelap obsidian monokrom bernuansa Black Hole untuk Lumi.
 */

export type LumiTheme = 'dark';

export const THEME_COLOR_DARK = '#020204';

export function getTheme(): LumiTheme {
  return 'dark';
}

export function applyTheme(): LumiTheme {
  if (typeof document === 'undefined') return 'dark';
  const root = document.documentElement;
  root.classList.add('dark');
  root.dataset.theme = 'dark';
  try {
    window.localStorage.setItem('lumi_theme', 'dark');
  } catch {
    // Abaikan jika penyimpanan lokal dibatasi browser.
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR_DARK);
  return 'dark';
}
