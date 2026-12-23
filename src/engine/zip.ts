import { zipSync } from 'fflate'
import { OUTPUT_SUFFIX } from './config'

const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

// Hanya nama dasar: bagian folder dan ".." dibuang supaya ZIP tidak pernah berisi path berbahaya.
// Karakter terlarang di Windows diganti "_", titik/spasi di ujung dibuang, nama perangkat diberi awalan.
function baseName(name: string): string {
  const parts = name.split(/[\\/]/).filter((p) => p !== '' && p !== '.' && p !== '..')
  // eslint-disable-next-line no-control-regex
  let base = (parts[parts.length - 1] ?? '').replace(/[\x00-\x1f:*?"<>|]/g, '_').replace(/[. ]+$/, '')
  if (base === '') base = 'file'
  return DEVICE.test(base.split('.')[0]) ? `_${base}` : base
}

export function zipFiles(files: { name: string; bytes: Uint8Array }[]): Uint8Array {
  const out: Record<string, Uint8Array> = Object.create(null)
  const used = new Set<string>() // huruf kecil: Windows/macOS tidak membedakan besar-kecil
  for (const f of files) {
    const base = baseName(f.name)
    const dot = base.lastIndexOf('.')
    const stem = dot > 0 ? base.slice(0, dot) : base
    const ext = dot > 0 ? base.slice(dot) : ''
    let name = base
    for (let k = 2; used.has(name.toLowerCase()); k++) name = `${stem} (${k})${ext}`
    used.add(name.toLowerCase())
    out[name] = f.bytes
  }
  return zipSync(out)
}

// Nama yang sudah berakhiran (hasil alat lain yang diteruskan) tidak diberi akhiran lagi.
export function outputName(original: string, ext: string): string {
  const dot = original.lastIndexOf('.')
  const stem = dot > 0 ? original.slice(0, dot) : original
  const done = stem.endsWith(OUTPUT_SUFFIX) && stem.length > OUTPUT_SUFFIX.length
  return `${stem}${done ? '' : OUTPUT_SUFFIX}.${ext}`
}
