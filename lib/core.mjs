import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { placementCheck } from './placement.mjs'
import { abi, checked, wasmBindings } from './abi.mjs'
const ext = process.platform === 'darwin' ? 'dylib' : 'so'
const path = fileURLToPath(new URL('../build/vein.' + ext, import.meta.url))
const choice = process.env.VEIN_BACKEND || 'auto'
export const backend = choice === 'auto' ? (existsSync(path) ? 'native' : 'wasm') : choice
if (!['wasm', 'native'].includes(backend)) throw Error('VEIN_BACKEND must be auto, native or wasm')
function nativeBindings() {
  try {
    const lib = createRequire(import.meta.url)('koffi').load(path)
    const empty = new Uint32Array(1)
    const trap = lib.func('int blood_last_trap_code(void)')
    return Object.fromEntries(
      Object.entries(abi).map(([name, [n, m]]) => {
        const fn = lib.func('vein_' + name, 'int', [
          ...Array(n).fill(['void *', 'size_t']).flat(),
          ...Array(m).fill('int'),
        ])
        return [
          name,
          checked(name, (params) => {
            const args = []
            for (let i = 0; i < n; i++) {
              const v = params[i]
              args.push(v.length ? v : empty, v.length)
            }
            const res = fn(...args, ...params.slice(n))
            if (trap()) throw Error('Blood runtime trap in ' + name)
            return res
          }),
        ]
      }),
    )
  } catch (e) {
    throw Error(
      'Native backend unavailable. Run npm run build:core or set VEIN_BACKEND=wasm. ' + e.message,
    )
  }
}
const bindings =
  backend === 'native'
    ? nativeBindings()
    : wasmBindings(readFileSync(new URL('../runtime/vein.wasm', import.meta.url)))
export const { layout, layout_v2: layoutV2, render: paint, anchor, hit, field, admit } = bindings
const { verdict, text: normalize } = bindings
export function clean(value) {
  // Short printable ASCII with single interior spaces is already canonical.
  // Leave all conversion, malformed UTF-16 and whitespace folding to the
  // existing UTF-8/Blood path. The length cap keeps the byte limit intact.
  if (typeof value === 'string' && value.length <= 512 && /^[!-~]+(?: [!-~]+)*$/.test(value))
    return value
  const input = Buffer.from(value),
    out = Buffer.alloc(input.length)
  const n = normalize(input, out)
  if (n < 0) throw Error('text exceeds 4 MiB')
  return out.toString('utf8', 0, n)
}
const checkPlacement = placementCheck(bindings)
export function outcome(trigger, observed, expect) {
  const check = expect?.below && observed ? checkPlacement(trigger, observed, expect) : null
  const result = verdict(1, +!!expect, +!!observed, +(check?.verified ?? true))
  return {
    dispatched: true,
    status: ['not_sent', 'unverified', 'not_visible', 'placement_mismatch', 'verified'][result],
    trigger,
    observed: observed ?? null,
    ...(check?.placement && { placement: check.placement }),
  }
}
