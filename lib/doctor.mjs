import { Session } from './session.mjs'
import { backend } from './core.mjs'
import { version } from './version.mjs'

// Exercise the public host and the selected binary in isolation. The
// synthetic control has no platform-dependent text or system font metrics.
export function doctor() {
  const s = new Session(
    '<style>body{margin:0}button{padding:0;width:50%;height:8px;background:red}section{width:max-content}div{width:7px}</style><button popovertarget="m" aria-label="Check"></button><section><div></div></section><aside id="m" popover></aside>',
    'doctor',
    32,
    16,
  )
  const original = s.observe().controls[0]
  if (original?.box[2] !== 16 || s.frame.elements.get(s.doc.querySelector('section'))?.box[2] !== 7)
    throw Error(
      'Layout check failed. Rebuild with npm run build:core or restore the matching bundled WASM.',
    )
  if (!original.actionable) throw Error('Hit testing check failed')
  const next = s.resize(64, 16).controls[0]
  if (next.box[2] !== 32 || !next.actionable || s.act(original.ref).status !== 'stale_ref')
    throw Error('Resize or reference check failed')
  const png = s.frame.png()
  if (
    png.toString('ascii', 1, 4) !== 'PNG' ||
    png.readUInt32BE(16) !== 64 ||
    png.readUInt32BE(20) !== 16
  )
    throw Error('PNG check failed')
  return {
    ok: true,
    version,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    backend,
    layout: true,
    hitTest: true,
    resize: true,
    png: true,
    scripts: false,
  }
}
