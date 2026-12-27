// Halaman uji: semua komponen dalam semua keadaan. Tema dan bahasa diganti lewat window.prefs.
import { createRawSnippet, mount, type Component } from 'svelte'
import '../src/ui/fonts.css'
import '../src/ui/theme.css'
import { setTheme } from '../src/ui/prefs.svelte'
import { setLang, t } from '../src/ui/i18n/index.svelte'
import { TARGET_PRESETS_KB } from '../src/ui/config'
import { formatBytes } from '../src/ui/format'
import Button from '../src/ui/components/Button.svelte'
import Chips from '../src/ui/components/Chips.svelte'
import Gauge from '../src/ui/components/Gauge.svelte'
import Stamp from '../src/ui/components/Stamp.svelte'
import Note from '../src/ui/components/Note.svelte'
import VersionCard from '../src/ui/components/VersionCard.svelte'
import Busy from '../src/ui/components/Busy.svelte'

;(window as any).prefs = { setLang, setTheme }

const app = document.getElementById('app')!
const KB = 1024
const text = (s: string) => createRawSnippet(() => ({ render: () => `<span>${s}</span>` }))
const noop = () => {}
// Pratinjau tiruan (data: diizinkan CSP img-src)
const thumb = (fill: string) =>
  'data:image/svg+xml,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="60" height="42"><rect width="60" height="42" fill="${fill}"/><rect x="7" y="8" width="14" height="19" fill="#33424d" opacity=".6"/><rect x="26" y="10" width="27" height="3" fill="#33424d" opacity=".5"/><rect x="26" y="17" width="27" height="3" fill="#33424d" opacity=".5"/><rect x="26" y="24" width="27" height="3" fill="#33424d" opacity=".5"/></svg>`)

function add<P extends Record<string, any>>(C: Component<P>, props: P) {
  mount(C, { target: app, props })
}

add(Button, { variant: 'primary', onclick: noop, children: text(t('action.download', { name: 'KTP-scan-kecil.pdf' })) })
add(Button, { variant: 'ghost', onclick: noop, children: text(t('action.closer')) })
add(Button, { variant: 'primary', onclick: noop, disabled: true, children: text('Nonaktif') })

add(Chips, {
  name: 'target',
  value: '200',
  onchange: noop,
  legend: t('target.question'),
  options: TARGET_PRESETS_KB.map((kb) => ({ value: String(kb), label: formatBytes(kb * KB, 'id') })),
})
const field = Object.assign(document.createElement('input'), { className: 'field', placeholder: t('target.custom') })
field.setAttribute('aria-label', t('target.question'))
app.append(field)

add(Gauge, { bytes: 1887437 })
add(Gauge, { bytes: 1887437, limitBytes: 200 * KB })
add(Gauge, { bytes: 50 * 1024 * KB, limitBytes: 200 * KB })
add(Gauge, { bytes: 260 * KB, limitBytes: 200 * KB })
add(Gauge, { bytes: 186 * KB, limitBytes: 200 * KB })
// Layar "Sudah muat": hasil 186 KB dibandingkan file asli 1,8 MB
const hasil = document.createElement('div')
hasil.dataset.case = 'hasil'
app.append(hasil)
mount(Gauge, { target: hasil, props: { bytes: 186 * KB, limitBytes: 200 * KB, scaleBytes: 1887437 } })

add(Note, { children: text(t('warn.smallestReadable', { size: '260 KB', target: '200 KB' })) })
add(Note, { children: text(t('warn.smallestReadableTextLost', { size: '260 KB', target: '200 KB' })) })

const card = { limitBytes: 200 * KB, notes: [], forced: false, readable: true, selected: false, name: 'versi', onselect: noop }
add(VersionCard, { ...card, kind: 'color', bytes: 186 * KB, thumb: thumb('#b9cfe4'), selected: true })
add(VersionCard, { ...card, kind: 'gray', bytes: 142 * KB, thumb: thumb('#c9cdd0') })
add(VersionCard, { ...card, kind: 'bw', bytes: 61 * KB, thumb: thumb('#ffffff'), notes: ['photos-only', 'q:62'] })
add(VersionCard, { ...card, kind: 'gray', bytes: 260 * KB })
add(VersionCard, { ...card, kind: 'bw', bytes: 194 * KB, forced: true, readable: false, notes: ['below-preferred-quality'] })

const stamps = document.createElement('div')
stamps.style.cssText = 'display:flex;gap:16px;align-items:center'
app.append(stamps)
mount(Stamp, { target: stamps, props: { bytes: 186 * KB, over: false } })
mount(Stamp, { target: stamps, props: { bytes: 260 * KB, over: true } })
mount(Stamp, { target: stamps, props: { bytes: 186 * KB, over: false, size: 'lg' } })

add(Busy, { label: t('busy.compressing'), oncancel: noop })
