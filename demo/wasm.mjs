// A single reusable 8 MiB arena for the two desktop demo sizes.
// The typed arrays passed into these exports never point into WASM itself.
let e, base
export async function boot(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {})
  e = instance.exports
  e.__wasm_call_ctors?.()
  base = e.blood_alloc(8388608, 16)
  if (!base) throw Error('Allocation failed')
}
function bind(name, writable = []) {
  return (...args) => {
    const raw = [],
      out = []
    let cursor = base
    for (const [i, value] of args.entries()) {
      if (!ArrayBuffer.isView(value)) {
        raw.push(value)
        continue
      }
      const start = cursor
      cursor += Math.max(16, Math.ceil(value.byteLength / 16) * 16)
      if (cursor > base + 8388608) throw Error('Demo memory limit')
      raw.push(start, value.length)
      new value.constructor(e.memory.buffer, start, value.length).set(value)
      if (writable.includes(i)) out.push([value, start])
    }
    const n = e['vein_' + name](...raw)
    for (const [value, start] of out)
      value.set(new value.constructor(e.memory.buffer, start, value.length))
    return n
  }
}
export const layout = bind('layout', [2, 3]),
  layoutV2 = bind('layout_v2', [3, 4]),
  paint = bind('render', [0, 2, 3]),
  anchor = bind('anchor', [1]),
  hit = bind('hit'),
  verify = bind('verify'),
  field = bind('field')
const text = bind('text', [1]),
  encoder = new TextEncoder(),
  decoder = new TextDecoder()
export function clean(s) {
  const bytes = encoder.encode(s),
    out = new Uint8Array(bytes.length)
  const n = text(bytes, out)
  if (n < 0) throw Error('Invalid text')
  return decoder.decode(out.subarray(0, n))
}
