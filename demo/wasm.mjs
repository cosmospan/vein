import { placementCheck } from '../lib/placement.mjs'
import { wasmBindings } from '../lib/abi.mjs'
let bindings
export async function boot(bytes) {
  bindings = wasmBindings(bytes)
}
const bind =
  (name) =>
  (...args) =>
    bindings[name](...args)
export const layout = bind('layout'),
  layoutV2 = bind('layout_v2'),
  paint = bind('render'),
  anchor = bind('anchor'),
  hit = bind('hit'),
  verify = bind('verify'),
  field = bind('field')
export const checkPlacement = placementCheck({ anchor, verify })
const text = bind('text'),
  encoder = new TextEncoder(),
  decoder = new TextDecoder()
export function clean(s) {
  const bytes = encoder.encode(s),
    out = new Uint8Array(bytes.length)
  const n = text(bytes, out)
  if (n < 0) throw Error('Invalid text')
  return decoder.decode(out.subarray(0, n))
}
