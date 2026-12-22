export type Theme = 'light' | 'dark' | 'system'

const KEY = 'optifile.theme'

function stored(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch {} // penyimpanan bisa diblokir browser; ikuti sistem
  return 'system'
}

export const theme = $state({ current: stored() })
document.documentElement.dataset.theme = theme.current

export function setTheme(t: Theme) {
  theme.current = t
  document.documentElement.dataset.theme = t
  try {
    localStorage.setItem(KEY, t)
  } catch {}
}
