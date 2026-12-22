import { PDFArray, PDFButton, PDFBool, PDFDict, PDFDocument, PDFDropdown, PDFName, PDFObject, PDFOptionList, PDFRef, PDFStream, PDFTextField, StandardFonts, degrees } from '@cantoo/pdf-lib'
import { AUTO_JPEG_QUALITY } from '../config'
import { decodeImage, encodeImage } from '../image/codec'
import { flattenAlpha, hasAlpha } from '../image/ops'
import { EngineError } from '../types'
import { decoded, pageContent, tokenize } from './content'
import { loadPdfjs } from './pdfjs'
import { renderPage } from './render'
import { loadDoc, stripPdfMetadata, savePdf } from './rewrite'
import { pageText, verifyPdf, type VerifyExpect } from './verify'

export type PageOps = { order: number[]; rotate?: Record<number, 90 | 180 | 270> }
export type Paper = 'A4' | 'F4' | 'fit'

const PAPER_PT = { A4: [595.28, 841.89], F4: [609.45, 935.43] } as const

const n = (s: string) => PDFName.of(s)

// Teks ternormalkan semua halaman sebuah PDF (loadPdfjs sudah memetakan error ke EngineError).
async function textsOf(bytes: Uint8Array): Promise<string[]> {
  const pdf = await loadPdfjs(bytes)
  try {
    const out: string[] = []
    for (let p = 0; p < pdf.numPages; p++) out.push(await pageText(pdf, p))
    return out
  } finally {
    await pdf.loadingTask.destroy()
  }
}

// Membuka sumber. Isian formulir diratakan dulu supaya nilainya tetap terlihat sebagai isi halaman
// dan tidak ada rantai widget/field yang menyeret halaman yang dibuang. Teks acuan diambil setelah diratakan.
async function prepare(bytes: Uint8Array): Promise<{ doc: PDFDocument; texts: string[] }> {
  const doc = await loadDoc(bytes)
  let src = bytes
  try {
    const form = doc.getForm()
    const fields = form.getFields()
    if (fields.length > 0) {
      // NeedAppearances: tampilan lama (/AP) bisa usang; buat ulang dari nilai (/V) sebelum diratakan.
      if (form.acroForm.dict.lookup(n('NeedAppearances')) === PDFBool.True) for (const f of fields) form.markFieldAsDirty(f.ref)
      // Field yang tampilannya dibuat ulang (ditandai di atas, atau tanpa /AP) digambar dengan Helvetica (WinAnsi);
      // teks di luar itu akan jadi "?" tanpa kabar, jadi ditolak. Option list menggambar semua opsinya.
      const known = new Set((await doc.embedFont(StandardFonts.Helvetica)).getCharacterSet())
      for (const f of fields) {
        if (!f.needsAppearancesUpdate()) continue
        const v =
          f instanceof PDFTextField ? [f.getText() ?? '']
          : f instanceof PDFDropdown ? f.getSelected()
          : f instanceof PDFOptionList ? f.getOptions()
          : f instanceof PDFButton ? f.acroField.getWidgets().flatMap((w) => Object.values(w.getAppearanceCharacteristics()?.getCaptions() ?? {}))
          : []
        for (const ch of v.join(' ')) if (ch.codePointAt(0)! >= 32 && !known.has(ch.codePointAt(0)!)) throw new Error('nilai isian di luar WinAnsi')
      }
      form.flatten()
      src = await doc.save()
    }
  } catch (e) {
    throw new EngineError('unsupported', e instanceof Error ? e.message : undefined)
  }
  return { doc, texts: await textsOf(src) }
}

// copyPages ikut menyalin halaman lain lewat tautan (/Dest, aksi GoTo, /P, /Parent widget).
// Rujukan itu diputus supaya halaman yang dibuang tidak ikut tersimpan.
// Batasan yang diketahui: tautan antar halaman yang sama-sama dipertahankan ikut terputus
// (sebelumnya pun mengarah ke salinan yatim). Bisa dipulihkan nanti kalau pengguna memintanya.
export function cutPageLinks(doc: PDFDocument): void {
  const kept = keptAnnots(doc)
  for (const page of doc.getPages()) {
    page.node.delete(n('B'))
    const annots = page.node.lookupMaybe(n('Annots'), PDFArray)
    if (!annots) continue
    for (let i = 0; i < annots.size(); i++) {
      const a = annots.lookupMaybe(i, PDFDict)
      if (!a) continue
      a.delete(n('Dest'))
      a.delete(n('P'))
      a.delete(n('AA'))
      if (a.lookupMaybe(n('A'), PDFDict)?.lookup(n('S')) === n('GoTo')) a.delete(n('A'))
      if (a.lookup(n('Subtype')) === n('Widget')) a.delete(n('Parent'))
      // Balasan, popup, dan induk anotasi hanya dipertahankan kalau anotasi tujuannya ada di halaman yang dipertahankan.
      for (const k of ['IRT', 'Popup', 'Parent']) {
        const v = a.get(n(k))
        if (v && !(v instanceof PDFRef && kept.has(v))) a.delete(n(k))
      }
    }
  }
}

function keptAnnots(doc: PDFDocument): Set<PDFRef> {
  const kept = new Set<PDFRef>()
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(n('Annots'), PDFArray)
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const r = annots!.get(i)
      if (r instanceof PDFRef) kept.add(r)
    }
  }
  return kept
}

// Halaman yang berbagi /Resources membawa gambar halaman lain. XObject dipangkas ke nama yang
// benar-benar dipakai (Do), menelusuri Form yang dipakai: Form tanpa /Resources memakai milik induknya
// (namanya ikut dihitung), Form ber-/Resources mendapat salinan terpangkas. Dict yang dibagi dikloning dulu.
// Content yang tak bisa dibaca: halaman dibiarkan utuh (tidak menebak), kecuali ada halaman yang dibuang:
// gambar halaman itu bisa tertinggal, jadi ditolak.
// Gambar yang bisa dijangkau lewat tiling Pattern (punya /Resources) atau soft mask ExtGState tidak bisa dipangkas
// per nama, jadi dianggap tak terbaca: ditolak kalau ada halaman yang dibuang. Shading tidak bisa memuat gambar.
// Batasan yang diketahui: font Type3 tanpa /Resources yang memakai XObject halaman (Do di CharProcs) kehilangan gambarnya.
class Unreadable extends Error {}

function drawnNames(bytes: Uint8Array): string[] {
  const used: string[] = []
  tokenize(bytes, (op, args) => {
    const last = args[args.length - 1]
    if (op === 'Do' && typeof last === 'string') used.push(last)
  })
  // Nama ber-escape (#xx) tidak dicocokkan.
  if (used.some((u) => u.includes('#'))) throw new Unreadable()
  return used
}

function reachesImages(res: PDFDict): boolean {
  const pats = res.lookupMaybe(n('Pattern'), PDFDict)
  const gss = res.lookupMaybe(n('ExtGState'), PDFDict)
  const dictOf = (o: unknown) => (o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null)
  return (
    !!pats?.keys().some((k) => dictOf(pats.lookup(k))?.has(n('Resources'))) ||
    !!gss?.keys().some((k) => dictOf(gss.lookup(k))?.lookup(n('SMask')) instanceof PDFDict)
  )
}

function pruneResources(doc: PDFDocument, res: PDFDict, bytes: Uint8Array, seen: Set<PDFStream>): PDFDict {
  if (reachesImages(res)) throw new Unreadable()
  const xo = res.lookupMaybe(n('XObject'), PDFDict)
  if (!xo) return res
  const keep = new Set<string>()
  const queue = drawnNames(bytes)
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    if (keep.has(name)) continue
    keep.add(name)
    const form: PDFObject | undefined = xo.lookup(n(name))
    if (!(form instanceof PDFStream) || form.dict.lookup(n('Subtype')) !== n('Form')) continue
    const own = form.dict.lookupMaybe(n('Resources'), PDFDict)
    // Hanya Form ber-/Resources yang ditandai (dipangkas sekali). Form tanpa /Resources harus ditelusuri ulang
    // di tiap konteks yang memakainya; pengulangan di satu konteks sudah dicegah oleh keep.
    if (own && seen.has(form)) continue
    const fb = decoded(form)
    if (!fb) throw new Unreadable()
    if (own) seen.add(form), form.dict.set(n('Resources'), pruneResources(doc, own, fb, seen))
    else queue.push(...drawnNames(fb))
  }
  const nx = xo.clone(doc.context)
  for (const k of xo.keys()) if (!keep.has(k.decodeText())) nx.delete(k)
  const nr = res.clone(doc.context)
  nr.set(n('XObject'), nx)
  return nr
}

function pruneXObjects(doc: PDFDocument, removed: boolean): void {
  for (const page of doc.getPages()) {
    const res = page.node.Resources()
    if (!res) continue
    try {
      const bytes = page.node.Contents() ? pageContent(page) : new Uint8Array(0)
      if (!bytes) throw new Unreadable()
      page.node.set(n('Resources'), pruneResources(doc, res, bytes, new Set()))
    } catch {
      if (removed) throw new EngineError('unsupported')
    }
  }
}

// Jaring pengaman: tidak boleh ada objek halaman di luar pohon halaman (halaman yang dibuang bocor
// lewat rujukan yang tidak diputus cutPageLinks).
export async function noStrayPages(bytes: Uint8Array): Promise<boolean> {
  const check = await PDFDocument.load(bytes, { updateMetadata: false })
  const tree = new Set(check.getPages().map((p) => p.ref))
  const annots = keptAnnots(check)
  for (const [ref, obj] of check.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue
    if (obj.get(n('Type')) === n('Page') && !tree.has(ref)) return false
    // Anotasi yang tidak tercantum di halaman mana pun bisa membawa komentar halaman yang dibuang.
    const isAnnot = obj.get(n('Type')) === n('Annot') || (obj.has(n('Subtype')) && obj.has(n('Rect')))
    if (isAnnot && !annots.has(ref)) return false
  }
  return true
}

// Hasil harus punya jumlah halaman sesuai, terbaca, dan teks halaman sama dengan sumbernya.
// removed: ada halaman sumber yang tidak ikut ke hasil.
async function finish(doc: PDFDocument, texts: string[] | null, pageCount: number, removed = false): Promise<Uint8Array> {
  if (pageCount < 1) throw new EngineError('unsupported')
  cutPageLinks(doc)
  pruneXObjects(doc, removed)
  stripPdfMetadata(doc)
  const bytes = await savePdf(doc)
  if (!(await noStrayPages(bytes))) throw new EngineError('verify-failed')
  const expect: VerifyExpect = {
    pageCount,
    textPages: texts ? texts.map((_, i) => i) : [],
    codes: new Map(),
    texts: new Map(texts?.map((t, i) => [i, t]) ?? []),
  }
  if (!(await verifyPdf(bytes, expect)).ok) throw new EngineError('verify-failed')
  return bytes
}

export async function mergePdfs(files: Uint8Array[]): Promise<Uint8Array> {
  if (files.length === 0) throw new EngineError('unsupported')
  const out = await PDFDocument.create({ updateMetadata: false })
  const texts: string[] = []
  for (const f of files) {
    const { doc, texts: t } = await prepare(f)
    texts.push(...t)
    for (const p of await out.copyPages(doc, doc.getPageIndices())) out.addPage(p)
  }
  return finish(out, texts, texts.length)
}

export async function arrangePages(bytes: Uint8Array, ops: PageOps): Promise<Uint8Array> {
  const { doc: src, texts: all } = await prepare(bytes)
  if (ops.order.length === 0 || ops.order.some((i) => !Number.isInteger(i) || i < 0 || i >= src.getPageCount())) throw new EngineError('unsupported')
  const out = await PDFDocument.create({ updateMetadata: false })
  for (const p of await out.copyPages(src, ops.order)) out.addPage(p)
  // Rotasi ditambahkan ke /Rotate halaman, bukan menimpanya.
  ops.order.forEach((orig, i) => {
    const add = ops.rotate?.[orig]
    if (add) {
      const page = out.getPage(i)
      page.setRotation(degrees((((page.getRotation().angle + add) % 360) + 360) % 360))
    }
  })
  return finish(out, ops.order.map((i) => all[i]), ops.order.length, new Set(ops.order).size < src.getPageCount())
}

export async function splitPages(bytes: Uint8Array): Promise<Uint8Array[]> {
  const { doc: src, texts: all } = await prepare(bytes)
  const parts: Uint8Array[] = []
  for (let i = 0; i < src.getPageCount(); i++) {
    const out = await PDFDocument.create({ updateMetadata: false })
    out.addPage((await out.copyPages(src, [i]))[0])
    parts.push(await finish(out, [all[i]], 1, src.getPageCount() > 1))
  }
  return parts
}

export async function imagesToPdf(images: Uint8Array[], opts: { paper: Paper; marginPt?: number }): Promise<Uint8Array> {
  const margin = opts.marginPt ?? 0
  if (images.length === 0 || !(margin >= 0)) throw new EngineError('unsupported')
  const doc = await PDFDocument.create({ updateMetadata: false })
  for (const bytes of images) {
    let img = await decodeImage(bytes)
    if (hasAlpha(img)) img = flattenAlpha(img)
    const jpg = await doc.embedJpg(await encodeImage(img, 'jpeg', AUTO_JPEG_QUALITY))
    const landscape = img.width > img.height
    let w: number, h: number
    if (opts.paper === 'fit') {
      // Catatan: 1 piksel = 1 pt, tapi sisi terpanjang halaman dibatasi sisi panjang A4 (rasio tetap).
      const fw = img.width + 2 * margin
      const fh = img.height + 2 * margin
      const k = Math.min(1, PAPER_PT.A4[1] / Math.max(fw, fh))
      ;[w, h] = [fw * k, fh * k]
    } else {
      const [short, long] = PAPER_PT[opts.paper]
      ;[w, h] = landscape ? [long, short] : [short, long]
    }
    if (2 * margin >= Math.min(w, h)) throw new EngineError('unsupported')
    const scale = Math.min((w - 2 * margin) / img.width, (h - 2 * margin) / img.height)
    const dw = img.width * scale
    const dh = img.height * scale
    doc.addPage([w, h]).drawImage(jpg, { x: (w - dw) / 2, y: (h - dh) / 2, width: dw, height: dh })
  }
  return finish(doc, null, images.length)
}

// Jumlah halaman saja, tanpa merender apa pun. PDF terkunci atau rusak tetap ditolak di sini (lewat loadPdfjs).
export async function pdfPageCount(bytes: Uint8Array): Promise<number> {
  const pdf = await loadPdfjs(bytes)
  try {
    return pdf.numPages
  } finally {
    await pdf.loadingTask.destroy()
  }
}

export async function pdfToImages(
  bytes: Uint8Array,
  opts: { pages?: number[]; format: 'jpeg' | 'png'; dpi?: number },
): Promise<Uint8Array[]> {
  const pdf = await loadPdfjs(bytes)
  try {
    const pages = opts.pages ?? Array.from({ length: pdf.numPages }, (_, i) => i)
    if (pages.some((p) => !Number.isInteger(p) || p < 0 || p >= pdf.numPages)) throw new EngineError('unsupported')
    const out: Uint8Array[] = []
    for (const p of pages) out.push(await encodeImage(await renderPage(pdf, p, opts.dpi ?? 150), opts.format, AUTO_JPEG_QUALITY))
    return out
  } finally {
    await pdf.loadingTask.destroy()
  }
}
