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

import { serveBatch, backend, openSession } from '../index.mjs'
import { createServer } from 'node:http'
test('batch only accepts fixed IDs, re-reads each source and isolates concurrent captures', async (t) => {
  for (const bad of [
    null,
    [],
    {},
    { '../path': source },
    { a: '' },
    { a: 2 },
    { a: 'https://user:secret@example.org/' },
  ])
    await assert.rejects(serveBatch(bad))
  let hits = 0
  const origin = createServer((req, res) => {
    hits++
    if (req.url === '/redirect') return res.writeHead(302, { location: '/private' }).end()
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end('<h1>Update ' + hits + '</h1><script>throw 1</script>')
  })
  origin.listen(0, '127.0.0.1')
  await once(origin, 'listening')
  t.after(() => origin.close())
  const base = 'http://127.0.0.1:' + origin.address().port
  const sources = {
    home: source,
    other: 'examples/overlay.html',
    news: base,
    denied: base + '/redirect',
  }
  const { url, token, close } = await serveBatch(sources)
  t.after(close)
  const post = (path, data, headers = {}) =>
    fetch(url + '/v1/' + path, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(data),
    })
  const md = (id) => post('markdown', { id })
  assert.equal((await post('markdown', { id: 'news' }, { authorization: '' })).status, 403)
  assert.equal((await post('markdown', { id: 'news' }, { origin: 'null' })).status, 403)
  for (const data of [
    { id: 'news', url: base },
    { id: 'news', code: '1' },
    { id: 'constructor' },
    { id: base },
    { id: 'news', path: source },
  ]) {
    assert.equal((await post('markdown', data)).status, 400)
  }
  for (const data of [
    { width: 0, height: 1 },
    { width: 4096, height: 4096 },
    { width: 1, height: 2, scale: 2 },
  ])
    assert.equal((await post('screenshot', { id: 'news', ...data })).status, 400)
  assert.equal(hits, 0)
  sources.news = 'invalid'
  for (let i = 1; i <= 2; i++) {
    const r = await md('news')
    assert.equal(r.headers.get('x-vein-backend'), backend)
    assert.match(r.headers.get('content-type'), /^text\/markdown/)
    assert.equal((await r.text()).trim(), '# Update ' + i)
  }
  assert.equal((await md('denied')).status, 400)
  assert.equal(hits, 3)
  const jobs = Array.from({ length: 16 }, (_, i) => ({
    id: i % 2 ? 'home' : 'other',
    width: i < 8 ? 360 + i : 370,
    height: 240,
  }))
  const buffers = await Promise.all(
    jobs.map(async (job) => {
      const res = await post('screenshot', job)
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('content-type'), 'image/png')
      return Buffer.from(await res.arrayBuffer())
    }),
  )
  for (const [i, { id, width, height }] of jobs.entries()) {
    const page = await openSession(sources[id], { width, height })
    assert.deepEqual(buffers[i], page.capture())
  }
})

test(
  'batch limits active source reads, rejects overload and recovers',
  { timeout: 20000 },
  async (t) => {
    const gate = Promise.withResolvers()
    let reads = 0,
      peak = 0
    const origin = createServer(async (req, res) => {
      peak = Math.max(peak, ++reads)
      await gate.promise
      reads--
      res.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Available</h1>')
    })
    origin.listen(0, '127.0.0.1')
    await once(origin, 'listening')
    t.after(() => origin.close())
    const { url, token, close } = await serveBatch({ test: 'http://127.0.0.1:' + origin.address().port })
    t.after(close)
    const send = () =>
      fetch(url + '/v1/markdown', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: '{"id":"test"}',
      }).then(async (res) => [res.status, await res.text()])
    const requests = Array.from({ length: 17 }, send)
    try {
      assert.equal((await Promise.race(requests))[0], 503)
    } finally {
      gate.resolve()
    }
    const results = await Promise.all(requests)
    assert.equal(results.filter(([status]) => status === 200).length, 16)
    assert(peak <= 4)
    assert.deepEqual(await send(), [200, '# Available'])
  },
)
