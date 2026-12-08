export type Theme = "light" | "dark"

export const THEME_KEY = "paper-pavilion:theme"

export function readTheme(): Theme {
  if (typeof document !== "undefined" && document.documentElement.dataset.theme === "dark") {
    return "dark"
  }
  return "light"
}

export function applyTheme(theme: Theme, persist = true) {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
  if (!persist) return
  try {
    window.localStorage.setItem(THEME_KEY, theme)
  } catch {
    // Private mode may reject writes; the current page still switches.
  }
}
