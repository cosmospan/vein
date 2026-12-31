import koffi from 'koffi'
import { fileURLToPath } from 'node:url'
const ext = process.platform === 'darwin' ? 'dylib' : 'so'
const lib = koffi.load(fileURLToPath(new URL('../build/vein.' + ext, import.meta.url)))
const trap = lib.func('int blood_last_trap_code(void)')
function bind(name, n, m) {
  const fn = lib.func('vein_' + name, 'int', [
    ...Array(n).fill(['void *', 'size_t']).flat(),
    ...Array(m).fill('int'),
  ])
  return (...params) => {
    const args = []
    if (params.length !== n + m) throw Error('bad arity')
    for (const [i, v] of params.entries()) {
      if (i < n) {
        if (!ArrayBuffer.isView(v) || v.BYTES_PER_ELEMENT !== (['text', 'admit'].includes(name) ? 1 : 4))
          throw Error('bad slice')
        args.push(v.length ? v : new Uint32Array(1), v.length)
      } else {
        if (!Number.isSafeInteger(v) || Math.abs(v) > 2147483647) throw Error('bad integer')
        args.push(v)
      }
    }
    const res = fn(...args)
    if (trap()) throw Error('Blood runtime trap in ' + name)
    return res
  }
}
export const layout = bind('layout', 4, 1),
  layoutV2 = bind('layout_v2', 5, 1),
  paint = bind('render', 4, 4),
  anchor = bind('anchor', 2, 2),
  hit = bind('hit', 1, 2)
const verify = bind('verify', 2, 3),
  verdict = bind('verdict', 0, 4),
  normalize = bind('text', 2, 0)
export function clean(value) {
  const input = Buffer.from(value),
    out = Buffer.alloc(input.length)
  const n = normalize(input, out)
  if (n < 0) throw Error('text exceeds 4 MiB')
  return out.toString('utf8', 0, n)
}
export function outcome(trigger, observed, expect) {
  const placed =
    expect?.below && observed
      ? verify(
          Int32Array.from(trigger),
          Int32Array.from(observed),
          expect.gap ?? 4,
          +(expect.edge !== 'left'),
          1,
        )
      : 1
  const result = verdict(1, +!!expect, +!!observed, placed)
  return {
    dispatched: true,
    status: ['not_sent', 'unverified', 'not_visible', 'placement_mismatch', 'verified'][result],
    trigger,
    observed: observed ?? null,
  }
}
export const field = bind('field', 1, 2),
  admit = bind('admit', 2, 3)
