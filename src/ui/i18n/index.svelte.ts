import { id } from './id'
import { en } from './en'

export type Lang = 'id' | 'en'
export type Key = keyof typeof id

const KEY = 'optifile.lang'
const dicts = { id, en }

function stored(): Lang {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'id' || v === 'en') return v
  } catch {} // penyimpanan bisa diblokir browser; pakai bawaan
  return 'id'
}

export const lang = $state({ current: stored() })
document.documentElement.lang = lang.current

export function setLang(l: Lang) {
  lang.current = l
  document.documentElement.lang = l
  try {
    localStorage.setItem(KEY, l)
  } catch {}
}

// "{nama}" di teks diganti nilai dari vars. Kunci yang tidak ada (mis. kunci galat yang dirakit dari kode) memakai
// pesan galat umum supaya layar tidak kosong.
export function t(key: Key, vars?: Record<string, string | number>): string {
  const d = dicts[lang.current]
  const s = d[key] ?? d['error.internal']
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s
}
