// Explicit preload for dedicated capture processes. Loading a different set
// of fonts affects every canvas in the process, including glyph fallback.
import { resolve } from 'node:path'
import { statSync } from 'node:fs'
const dir = process.env.VEIN_FONT_DIR
if (!dir || !statSync(dir, { throwIfNoEntry: false })?.isDirectory())
  throw Error('Set VEIN_FONT_DIR to a readable font directory')
process.env.DISABLE_SYSTEM_FONTS_LOAD = '1'
const { GlobalFonts } = await import('@napi-rs/canvas')
if (!GlobalFonts.loadFontsFromDir(resolve(dir))) throw Error('No usable fonts in VEIN_FONT_DIR')
