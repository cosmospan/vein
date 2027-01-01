// Slice count, scalar count and writable slices in the generated C header.
export const abi = {
  layout: [4, 1, [2, 3]],
  layout_v2: [5, 1, [3, 4]],
  render: [4, 4, [0, 2, 3]],
  anchor: [2, 2, [1]],
  hit: [1, 2, []],
  verify: [2, 3, []],
  verdict: [0, 4, []],
  text: [2, 0, [1]],
  field: [1, 2, []],
  admit: [2, 3, []],
}
export function checked(name, call) {
  const [n, m, writable] = abi[name]
  const bytes = name === 'text' || name === 'admit'
  return (...params) => {
    if (params.length !== n + m) throw Error('bad arity')
    for (let i = 0; i < n; i++) {
      const v = params[i]
      if (
        !(bytes ? v instanceof Uint8Array : v instanceof Int32Array || v instanceof Uint32Array) ||
        !(v.buffer instanceof ArrayBuffer) ||
        v.buffer.detached
      )
        throw Error('bad slice')
      for (let j = 0; j < i; j++) {
        const other = params[j]
        if (
          v.buffer === other.buffer &&
          v.byteLength &&
          other.byteLength &&
          v.byteOffset < other.byteOffset + other.byteLength &&
          other.byteOffset < v.byteOffset + v.byteLength &&
          (writable.includes(i) || writable.includes(j))
        )
          throw Error('overlapping slices')
      }
    }
    for (let i = n; i < params.length; i++)
      if (!Number.isInteger(params[i]) || params[i] < -2147483648 || params[i] > 2147483647)
        throw Error('bad integer')
    return call(params)
  }
}
export function wasmBindings(bytes) {
  const module = new WebAssembly.Module(bytes)
  let e, base, capacity
  function reset() {
    e = new WebAssembly.Instance(module, {}).exports
    e.__wasm_call_ctors?.()
    capacity = 0
  }
  reset()
  return Object.fromEntries(
    Object.entries(abi).map(([name, [n, , writable]]) => {
      if (typeof e['vein_' + name] !== 'function') throw Error('Missing Blood export ' + name)
      return [
        name,
        checked(name, (params) => {
          const raw = []
          let size = 0
          for (let i = 0; i < n; i++) {
            const v = params[i]
            raw.push(size, v.length)
            size += Math.max(16, Math.ceil(v.byteLength / 16) * 16)
          }
          if (size > 96 * 1024 * 1024) throw Error('WASM scratch limit exceeded')
          try {
            // A forced paint never reads old pixels. Only exact-size slices
            // qualify, since callers may keep data past the end of a frame.
            const overwrite =
              name === 'render' && params[7] !== 0 && params[0].length === params[4] * params[5]
            if (size > capacity) {
              if (capacity) e.blood_free(base, capacity)
              // Round large requests to WASM pages. A few command bytes
              // beyond a power-of-two framebuffer should not double it.
              capacity =
                size > 1048576
                  ? Math.ceil(size / 65536) * 65536
                  : Math.max(4096, 2 ** Math.ceil(Math.log2(size)))
              base = e.blood_alloc(capacity, 16) >>> 0
              if (!base) throw Error('WASM allocation failed')
            }
            for (let i = 0; i < n; i++) {
              const v = params[i]
              const ptr = (raw[i * 2] += base)
              if (!v.byteLength || (i === 0 && overwrite)) continue
              new Uint8Array(e.memory.buffer, ptr, v.byteLength).set(
                new Uint8Array(v.buffer, v.byteOffset, v.byteLength),
              )
            }
            const result = e['vein_' + name](...raw, ...params.slice(n))
            if (new Int32Array(e.memory.buffer, e.__blood_last_trap_ptr(), 1)[0])
              throw Error('Blood runtime trap in ' + name)
            // Blood validates every paint command before touching outputs.
            if (name === 'render' && result < 0) return result
            for (const i of writable) {
              const v = params[i]
              if (!v.byteLength) continue
              new Uint8Array(v.buffer, v.byteOffset, v.byteLength).set(
                new Uint8Array(e.memory.buffer, raw[i * 2], v.byteLength),
              )
            }
            return result
          } catch (error) {
            reset()
            throw error
          }
        }),
      ]
    }),
  )
}
