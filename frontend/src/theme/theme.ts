export type Theme = 'dark' | 'light'

const STORAGE_KEY = 'scanister.theme'

/** Read the stored theme; falls back to dark when missing or storage is unavailable. */
export function getStoredTheme(): Theme {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

/** Apply the theme to the document (drives the CSS token overrides). */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
}

/** Remember the theme for this device. Storage failures are ignored. */
export function setStoredTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // localStorage can throw (private mode, quota); theming still works in-memory.
  }
}

export function toggleTheme(current: Theme): Theme {
  return current === 'dark' ? 'light' : 'dark'
}
