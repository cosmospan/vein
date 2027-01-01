import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const artifacts = [
  'vein.a',
  process.platform === 'darwin' ? 'vein.dylib' : 'vein.so',
  'vein.h',
  'vein.wasm',
  'demo.html',
  'inspect.js',
]
function build() {
  execFileSync('sh', ['build.sh'], { stdio: 'inherit' })
  return Object.fromEntries(
    artifacts.map((file) => [file, hash('sha256', readFileSync('build/' + file))]),
  )
}
const first = build()
const second = build()
assert.deepEqual(second, first, 'Two builds produced different artifacts')
assert.equal(
  second['vein.wasm'],
  hash('sha256', readFileSync('runtime/vein.wasm')),
  'Bundled module differs from source',
)
console.log(JSON.stringify(second, null, 2))
