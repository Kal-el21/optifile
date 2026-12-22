import { call, cancel } from '../src/ui/engine-client'

// Dipakai Playwright lewat page.evaluate
;(window as any).engine = { call, cancel }
