const KB = 1024
const MB = 1024 * 1024

// 1 KB = 1024 B. KB tanpa desimal, MB satu desimal kecuali bulat ("2 MB"); id memakai koma desimal.
export function formatBytes(n: number, lang: 'id' | 'en'): string {
  if (n < KB) return `${n} B`
  const kb = Math.round(n / KB)
  if (kb < 1024) return `${kb} KB`
  const mb = (n / MB).toFixed(1).replace(/\.0$/, '')
  return `${lang === 'id' ? mb.replace('.', ',') : mb} MB`
}

// "300", "300 KB", "0,5 MB", "1.5mb" → byte. Angka tanpa satuan dianggap KB.
export function parseTarget(input: string): number | null {
  const m = input.trim().toLowerCase().match(/^(\d+(?:[.,]\d+)?)\s*(kb|mb)?$/)
  if (!m) return null
  const bytes = Math.round(Number(m[1].replace(',', '.')) * (m[2] === 'mb' ? MB : KB))
  return bytes > 0 ? bytes : null
}
