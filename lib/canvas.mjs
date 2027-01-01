import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
let create, renderer
// The native text renderer is process-wide. Only choose a default in
// Vein's own process. Library consumers retain their host configuration.
export function configureCLI() {
  renderer = process.env.VEIN_TEXT_RENDERER ?? 'system'
  if (renderer !== 'system' && renderer !== 'portable')
    throw Error('VEIN_TEXT_RENDERER must be system or portable')
}

// A geometry-only session may never need a native font or bitmap.
export function createCanvas(width, height) {
  if (!create) {
    // Name lookup and fallback work without eagerly enumerating every
    // installed face. Vein never requests GlobalFonts.families.
    const lazy = renderer === 'system' && process.env.DISABLE_SYSTEM_FONTS_LOAD === undefined
    if (lazy) process.env.DISABLE_SYSTEM_FONTS_LOAD = '1'
    try {
      const canvas = require('@napi-rs/canvas')
      if (renderer) canvas.setTextRenderer(renderer)
      create = canvas.createCanvas
    } finally {
      if (lazy) delete process.env.DISABLE_SYSTEM_FONTS_LOAD
    }
  }
  return create(width, height)
}
