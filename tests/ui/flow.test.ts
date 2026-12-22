import { expect, it } from 'vitest'
import { actionsFor, type Picked } from '../../src/ui/flow.svelte'
import type { FileKind } from '../../src/engine/types'

const files = (...kinds: FileKind[]): Picked[] => kinds.map((kind, i) => ({ name: `f${i}`, bytes: new Uint8Array(1), kind }))

it.each([
  ['1 PDF', files('pdf'), ['compress', 'arrange', 'pdf-to-images']],
  ['2 PDF', files('pdf', 'pdf'), ['compress', 'merge']],
  ['3 PDF', files('pdf', 'pdf', 'pdf'), ['compress', 'merge']],
  ['1 gambar', files('jpeg'), ['compress', 'convert', 'images-to-pdf']],
  ['1 HEIC', files('heic'), ['compress', 'convert', 'images-to-pdf']],
  ['2 gambar', files('png', 'webp'), ['compress', 'images-to-pdf', 'convert']],
  ['PDF dan gambar', files('pdf', 'jpeg'), ['compress']],
  ['gambar dan PDF', files('avif', 'pdf', 'pdf'), ['compress']],
])('%s', (_, picked, expected) => {
  expect(actionsFor(picked)).toEqual(expected)
})
