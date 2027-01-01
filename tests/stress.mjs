// Offline churn test. Keep a few frames live but discard each Session.
import assert from 'node:assert/strict'
import { hash } from 'node:crypto'
import { Session, backend } from '../index.mjs'

const batch = 500
const held = []
function exercise(offset) {
  for (let i = offset; i < offset + batch; i++) {
    const width = 300 + (i % 21)
    const html =
      '<style>body{margin:0}main{display:flex;height:60px;align-items:center}button{padding:0;width:50%;height:20px}</style><main><button popovertarget="m">Open ' +
      i +
      '</button></main><aside popover id="m">Details</aside>'
    const page = new Session(html, 'stress', width, 100)
    const view = page.observe()
    const [control] = view.controls
    assert.equal(control.name, 'Open ' + i)
    assert.deepEqual(control.box, [0, 20, Math.round(width / 2), 20])
    const next = page.resize(400, 120)
    assert.equal(page.act(control.ref).status, 'stale_ref')
    assert.deepEqual(next.controls[0].box, [0, 20, 200, 20])
    if (i % 100 === 0) {
      const frame = page.frame
      const digest = hash('sha256', frame.png())
      assert.equal(page.act(next.controls[0].ref).dispatched, true)
      page.frame.png()
      if (held.length === 5) held.shift()
      held.push({ frame, digest })
    }
  }
  for (const { frame, digest } of held) assert.equal(hash('sha256', frame.png()), digest)
}
const samples = []
for (let round = 0; round < 6; round++) {
  exercise(round * batch)
  global.gc()
  global.gc()
  const { heapUsed, arrayBuffers, rss } = process.memoryUsage()
  samples.push({ sessions: (round + 1) * batch, heapUsed, arrayBuffers, rss })
}
const delta = (key) => samples.at(-1)[key] - samples[0][key]
console.log(
  JSON.stringify(
    {
      backend,
      node: process.version,
      samples,
      heapGrowth: delta('heapUsed'),
      bufferGrowth: delta('arrayBuffers'),
    },
    null,
    2,
  ),
)
// A retained DOM per iteration quickly exceeds this allowance. RSS also
// includes allocator arenas and native font caches, so report it separately.
assert.ok(delta('heapUsed') < 8 * 1024 * 1024, 'excess retained JS heap')
assert.ok(delta('arrayBuffers') < 2 * 1024 * 1024, 'excess retained array buffers')
