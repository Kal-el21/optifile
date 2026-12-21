import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from '@cantoo/pdf-lib'

export type Matrix = number[]

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

// Hasil kali m lalu c (urutan konvensi PDF)
export function mul(m: Matrix, c: Matrix): Matrix {
  return [
    m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3],
    m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3],
    m[4] * c[0] + m[5] * c[2] + c[4], m[4] * c[1] + m[5] * c[3] + c[5],
  ]
}

// Isi stream yang sudah didekode, atau null kalau tidak bisa didekode.
export function decoded(stream: PDFStream): Uint8Array | null {
  try {
    if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode() as Uint8Array
    // Stream buatan pdf-lib di memori (mis. hasil flatten) menyimpan isi terkompresi di getContents().
    return typeof (stream as any).getUnencodedContents === 'function' ? (stream as any).getUnencodedContents() : stream.getContents()
  } catch {
    return null
  }
}

export function pageContent(page: PDFPage): Uint8Array | null {
  const c = page.node.Contents()
  const streams = c instanceof PDFArray ? c.asArray().map((o) => page.doc.context.lookup(o)) : [c]
  const parts: Uint8Array[] = []
  for (const s of streams) {
    if (!(s instanceof PDFStream)) return null
    const b = decoded(s)
    if (!b) return null
    parts.push(b, new Uint8Array([10]))
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const isSpace = (c: number) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0
const isDelim = (c: number) => '()<>[]{}/%'.includes(String.fromCharCode(c))

// Tokenizer minimal: memanggil onOp(operator, operan) untuk tiap operator.
// Operan berisi angka dan nama (tanpa "/"); string, array, dict, dan BI..EI dilewati.
export function tokenize(b: Uint8Array, onOp: (op: string, args: (number | string)[]) => void): void {
  let args: (number | string)[] = []
  let i = 0
  while (i < b.length) {
    const c = b[i]
    if (isSpace(c)) i++
    else if (c === 0x25) {
      while (i < b.length && b[i] !== 10 && b[i] !== 13) i++
    } else if (c === 0x28) {
      // string literal: kurung bersarang dan escape
      let depth = 0
      do {
        if (b[i] === 0x5c) i++
        else if (b[i] === 0x28) depth++
        else if (b[i] === 0x29) depth--
        i++
      } while (depth > 0 && i < b.length)
    } else if (c === 0x3c && b[i + 1] === 0x3c) i += 2 // "<<": isi dict ditokenisasi biasa
    else if (c === 0x3c) {
      while (i < b.length && b[i] !== 0x3e) i++
      i++
    } else if (c === 0x2f) {
      let j = i + 1
      while (j < b.length && !isSpace(b[j]) && !isDelim(b[j])) j++
      args.push(String.fromCharCode(...b.subarray(i + 1, j)))
      i = j
    } else if (isDelim(c)) i++ // [ ] << >> { } ) dilewati; isinya ikut jadi operan biasa
    else {
      let j = i
      while (j < b.length && !isSpace(b[j]) && !isDelim(b[j])) j++
      const t = String.fromCharCode(...b.subarray(i, j))
      i = j
      const n = Number(t)
      if (!Number.isNaN(n)) args.push(n)
      else {
        if (t === 'BI') {
          // lewati data gambar inline sampai EI yang berdiri sendiri
          while (i < b.length && !(b[i] === 0x45 && b[i + 1] === 0x49 && isSpace(b[i - 1]) && (i + 2 >= b.length || isSpace(b[i + 2])))) i++
          i += 2
        } else onOp(t, args)
        args = []
      }
    }
  }
}

function walk(
  doc: PDFDocument,
  bytes: Uint8Array,
  resources: PDFDict | undefined,
  base: Matrix,
  seen: Set<string>,
  budget: { forms: number },
  onImage: (ref: PDFRef, ctm: number[]) => void,
  onUnknown: (ref: PDFRef) => void,
): void {
  let ctm = base
  const stack: Matrix[] = []
  const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict)
  tokenize(bytes, (op, args) => {
    if (op === 'q') stack.push(ctm)
    else if (op === 'Q') ctm = stack.pop() ?? ctm
    else if (op === 'cm' && args.length >= 6 && args.slice(-6).every((a) => typeof a === 'number')) {
      ctm = mul(args.slice(-6) as number[], ctm)
    } else if (op === 'Do' && typeof args[args.length - 1] === 'string') {
      const ref = xobjects?.get(PDFName.of(args[args.length - 1] as string))
      const xo = ref instanceof PDFRef ? doc.context.lookup(ref) : undefined
      if (!(ref instanceof PDFRef) || !(xo instanceof PDFStream)) return
      const subtype = xo.dict.get(PDFName.of('Subtype'))
      if (subtype === PDFName.of('Image')) onImage(ref, ctm)
      else if (subtype === PDFName.of('Form') && !seen.has(ref.toString())) {
        const own = xo.dict.lookupMaybe(PDFName.of('Resources'), PDFDict)
        const content = decoded(xo)
        if (!content) return markUnknown(doc, own ?? resources, new Set(seen).add(ref.toString()), onUnknown)
        // Batas jumlah kunjungan Form agar Form yang saling bersarang tidak membekukan Worker.
        if (--budget.forms < 0) throw new Error('terlalu banyak Form')
        const m = xo.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray)
        const nums = m?.asArray().map((o) => (o instanceof PDFNumber ? o.asNumber() : NaN))
        const fm = nums && nums.length === 6 && nums.every((n) => !Number.isNaN(n)) ? nums : IDENTITY
        walk(doc, content, own ?? resources, mul(fm, ctm), new Set(seen).add(ref.toString()), budget, onImage, onUnknown)
      }
    }
  })
}

// Menandai semua gambar yang bisa dijangkau dari resource ini (termasuk di dalam Form)
// sebagai tidak diketahui ukurannya.
function markUnknown(doc: PDFDocument, resources: PDFDict | undefined, visited: Set<string>, onUnknown: (ref: PDFRef) => void): void {
  try {
    const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict)
    for (const [, ref] of xobjects?.entries() ?? []) {
      const xo = ref instanceof PDFRef ? doc.context.lookup(ref) : undefined
      if (!(ref instanceof PDFRef) || !(xo instanceof PDFStream)) continue
      const subtype = xo.dict.get(PDFName.of('Subtype'))
      if (subtype === PDFName.of('Image')) onUnknown(ref)
      else if (subtype === PDFName.of('Form') && !visited.has(ref.toString())) {
        // Set dipakai bersama: cukup tahu apa yang terjangkau, jadi tiap Form dikunjungi sekali.
        visited.add(ref.toString())
        markUnknown(doc, xo.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) ?? resources, visited, onUnknown)
      }
    }
  } catch {
    // Catatan: resource rusak tidak bisa ditelusuri lagi; cukup berhenti.
  }
}

// Menelusuri content stream halaman; onImage dipanggil tiap gambar digambar (termasuk
// di dalam Form XObject) beserta CTM-nya. Kalau halaman atau Form tak bisa ditelusuri
// sampai habis, onUnknown dipanggil untuk semua gambar yang dijangkau resource-nya.
export function walkContent(
  doc: PDFDocument,
  page: PDFPage,
  onImage: (ref: PDFRef, ctm: number[]) => void,
  onUnknown: (ref: PDFRef) => void = () => {},
): void {
  const resources = page.node.Resources()
  try {
    const bytes = pageContent(page)
    if (!bytes) return markUnknown(doc, resources, new Set(), onUnknown)
    walk(doc, bytes, resources, IDENTITY, new Set(), { forms: 10000 }, onImage, onUnknown)
  } catch {
    markUnknown(doc, resources, new Set(), onUnknown)
  }
}
