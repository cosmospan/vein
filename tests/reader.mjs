import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { createServer } from 'node:http'
import { loadImage, createCanvas } from '@napi-rs/canvas'

const run = (...args) => promisify(execFile)('build/vein-reader', args, { timeout: 15000 })
async function setup(t, html) {
  const dir = await mkdtemp(join(tmpdir(), 'vein-reader-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const page = join(dir, 'record.html')
  await writeFile(page, html)
  return { page, out: join(dir, 'out.png') }
}
test('reader handles entities, inert content and HTML whitespace', async (t) => {
  const { page } = await setup(
    t,
    '<title>Test</title><style>p {color:red}</style><h2> A &amp; B </h2><p>alpha    <b>β</b>eta <span hidden>never</span> 👋</p><script>alert(1)</script><p popover>hidden</p>',
  )
  const { stdout, stderr } = await run('text', page)
  assert.equal(stdout, 'A & B\nalpha βeta 👋\n')
  assert.match(stderr, /omits page CSS/)
})
test('reader PNGs wrap at the viewport, clip, and protect existing paths', async (t) => {
  const { page, out } = await setup(
    t,
    '<h1>Heading</h1><p>One two three four five six seven eight nine ten.</p>',
  )
  const shoot = (file, w, h) =>
    run('screenshot', page, '--out', file, '--width', String(w), '--height', String(h))
  async function lastRow(file, w, h) {
    const result = JSON.parse((await shoot(file, w, h)).stdout)
    assert.deepEqual(result, { backend: 'native', mode: 'reader', width: w, height: h, blocks: 2 })
    const img = await loadImage(await readFile(file))
    assert.equal(img.width, w)
    assert.equal(img.height, h)
    const ctx = createCanvas(w, h).getContext('2d')
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, w, h)
    let last = -1
    for (let i = 0; i < data.length; i += 4) if (data[i] < 230) last = Math.floor(i / 4 / w)
    return last
  }
  const large = await lastRow(out, 800, 300)
  assert.ok(large > 80 && large < 110)
  assert.ok((await lastRow(out + '-small', 130, 300)) > large + 25)
  assert.equal(await lastRow(out + '-tiny', 1, 1), -1)
  const png = await readFile(out)
  await assert.rejects(shoot(out, 130, 300), /new file/)
  assert.deepEqual(await readFile(out), png)
  for (const width of [0, 4097, '128px', 1.5]) await assert.rejects(shoot(out, width, 100), /dimension/)
})
test('reader bounds HTML, word count, ports, credentials and transport', async (t) => {
  const { page, out } = await setup(t, '<p>' + 'a '.repeat(65537) + '</p>')
  await assert.rejects(run('screenshot', page, '--out', out), /word limit/)
  await writeFile(page, Buffer.alloc(4194305, 65))
  await assert.rejects(run('text', page), /oversized/)
  await writeFile(page, Buffer.from([0xff, 0xff]))
  await assert.rejects(run('text', page), /UTF-8/)
  await assert.rejects(run('text', 'http://127.0.0.1:25/'), /disallowed/)
  await assert.rejects(run('text', 'https://user@example.invalid/'), /credentials/)
  await assert.rejects(run('text', 'file:///not.html'), /expected HTTP/)
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    if (req.url === '/redirect') return res.writeHead(302, { location: '/' }).end()
    if (req.url === '/wrong')
      return res.writeHead(200, { 'content-type': 'text/html-wrong' }).end('<p>A')
    res.setHeader('content-encoding', 'gzip')
    res.end(gzipSync(req.url === '/big' ? Buffer.alloc(4194305, 65) : '<p>Content'))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  assert.equal((await run('text', base)).stdout, 'Content\n')
  for (const path of ['/redirect', '/big', '/wrong']) await assert.rejects(run('text', base + path))
})
