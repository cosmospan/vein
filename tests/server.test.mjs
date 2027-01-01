import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { serveHTTP } from '../lib/server.mjs'
const source = 'examples/directory.html'
test('HTTP session requires its launch token and rejects navigation, code and oversized input', async (t) => {
  const { url, token, close } = await serveHTTP(source)
  t.after(close)
  const post = (path, body = {}, headers = {}, method = 'POST') =>
    fetch(url + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, ...headers },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    })
  assert.equal((await post('/observe', {}, { authorization: '' })).status, 403)
  assert.equal((await post('/observe', {}, { origin: 'null' })).status, 403)
  assert.equal((await post('/observe', {}, {}, 'GET')).status, 405)
  assert.equal((await post('/observe', {}, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await post('/eval')).status, 404)
  assert.equal((await post('/read', { formats: ['text'], source: 'https://example.org/' })).status, 400)
  assert.equal((await post('/observe', { data: 'a'.repeat(65536) })).status, 413)
  const view = await (await post('/observe')).json()
  const ref = view.controls[0].ref
  const click = await (
    await post('/act', { ref, expect: { selector: '#menu', below: true, gap: 8, tolerance: 0 } })
  ).json()
  assert.equal(click.status, 'verified')
  const doc = await (await post('/read', { formats: ['markdown', 'links'] })).json()
  assert.equal(doc.snapshot, click.snapshot)
  assert.match(doc.data.markdown, /### Categories/)
  const extracted = await (await post('/extract', { fields: { category: '#menu h3' } })).json()
  assert.equal(extracted.data.category, 'Categories')
  assert.equal((await (await post('/act', { ref })).json()).status, 'stale_ref')
  const resized = await (await post('/resize', { width: 900, height: 600 })).json()
  assert.notEqual(resized.snapshot, doc.snapshot)
  const png = await post('/capture')
  assert.equal(png.headers.get('x-vein-snapshot'), resized.snapshot)
  assert.equal(png.headers.get('content-type'), 'image/png')
  assert.equal(Buffer.from(await png.arrayBuffer()).readUInt32BE(16), 900)
  const pdf = await post('/capture', { format: 'pdf', fullPage: true })
  assert.equal(pdf.headers.get('content-type'), 'application/pdf')
  assert.equal(
    Buffer.from(await pdf.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    '%PDF-',
  )
})
test(
  'serve prints loopback access details and keeps secrets out of responses',
  { timeout: 20000 },
  async (t) => {
    const child = spawn(process.execPath, ['cli.mjs', 'serve', source, '--width', '390'])
    t.after(() => child.kill())
    const lines = createInterface({ input: child.stdout })
    const [line] = await once(lines, 'line')
    const { url, token } = JSON.parse(line)
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.match(token, /^[0-9a-f]{64}$/)
    const res = await fetch(url + '/observe', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: '{}',
    })
    const body = await res.text()
    assert.equal(body.includes(token), false)
    assert.equal(JSON.parse(body).viewport.width, 390)
  },
)
