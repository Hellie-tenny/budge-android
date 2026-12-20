// Light / dark mode. The choice is 'system' (follow the phone), 'light' or 'dark'.
// It is kept on this device only (not synced, not in backups) and read before the app draws, so there is no flash.
// A "dark" class on <html> switches the colours in index.css.

const KEY = 'budgie.theme'
const query = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null)

export const getTheme = () => {
  try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system' } catch { return 'system' }
}
export const isDark = theme => theme === 'dark' || (theme === 'system' && !!query()?.matches)

export function applyTheme(theme = getTheme()) {
  const dark = isDark(theme)
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#14142b' : '#f3f4f8') // browser bar colour, if the page has one
}

export function setTheme(theme) {
  try { theme === 'system' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, theme) } catch { /* private mode: the choice lasts until the app closes */ }
  applyTheme(theme)
}

// While the choice is 'system', follow the phone when it switches between light and dark.
export function watchSystemTheme() {
  const q = query()
  if (!q) return () => {}
  const f = () => { if (getTheme() === 'system') applyTheme('system') }
  q.addEventListener?.('change', f)
  return () => q.removeEventListener?.('change', f)
}
