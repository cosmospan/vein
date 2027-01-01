import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { loadImage, createCanvas } from '@napi-rs/canvas'
import { Session, readDocument } from '../index.mjs'
const run = (...args) => promisify(execFile)(process.execPath, ['cli.mjs', ...args])

test('readDocument shares one source and resolves base URLs without fetching links or media', async (t) => {
  let requests = 0
  const server = createServer((req, res) => {
    requests++
    res.setHeader('Content-Type', 'text/html')
    res.end(
      '<html lang="en"><title> Example </title><base href="/catalog/"><meta name=description content="Items"><link rel=canonical href=index>' +
        '<h1>Store</h1><script>fetch("/more")</script><template>template</template><div hidden>hidden</div><p>See <a href="a(b)"><img src=x alt="A &amp; B"></a>.</p>' +
        '<table><caption>Prices</caption><tr><th>Name<th>Price<tr><td>Apple<td>4</table><div popover>Closed</div>',
    )
  }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  for (const names of [[], ['pdf'], ['links', 'links'], ['__proto__'], Array(1)])
    await assert.rejects(readDocument(base, names), /distinct/)
  await assert.rejects(run('markdown', base, '--width', '100'), /optional --out/)
  assert.equal(requests, 0)
  const formats = ['metadata', 'links', 'html', 'text', 'markdown', 'tables']
  const pending = readDocument(base, formats)
  formats.pop()
  const { data, digest, warnings } = await pending
  assert.equal(requests, 1)
  assert.match(digest, /^[a-f0-9]{64}$/)
  assert.equal(data.metadata.language, 'en')
  assert.equal(data.metadata.title, 'Example')
  assert.equal(data.metadata.canonical, base + '/catalog/index')
  assert.deepEqual(data.links, [{ href: 'a(b)', url: base + '/catalog/a(b)', label: 'A & B' }])
  assert.deepEqual(data.tables, [
    {
      caption: 'Prices',
      rows: [
        ['Name', 'Price'],
        ['Apple', '4'],
      ],
    },
  ])
  assert.match(data.html, /<script>/)
  assert.ok(warnings.some((w) => w.includes('untrusted')))
  assert.ok(data.markdown.includes('# Store\n\nSee [A &amp; B](' + base + '/catalog/a%28b%29).'))
  assert.equal(data.text, 'Store\nSee A & B.\nPrices\nName Price\nApple 4')
})
test('document exports preserve code fences, filter destinations and bound expansion', async (t) => {
  const page = new Session(
    '<p><a href="javascript:alert(1)">Unsafe</a> <a href="https://a:b@test.invalid/">Private</a> <a href="next.html">Next</a></p><pre>code\n\n\n\x60\x60\x60</pre>',
  )
  const { data, snapshot } = page.read(['links', 'markdown'])
  assert.equal(snapshot, page.snapshot)
  assert.match(data.markdown, /Unsafe Private \[Next\]\(next.html\)/)
  assert.ok(data.markdown.endsWith('\x60\x60\x60\x60\ncode\n\n\n\x60\x60\x60\n\x60\x60\x60\x60'))
  assert.ok(data.links.every((l) => l.url === null))
  const pre = new Session('<pre><a href="/item">Item</a></pre>')
  assert.deepEqual(pre.read(['text', 'links']).data, {
    text: 'Item',
    links: [{ href: '/item', url: null, label: 'Item' }],
  })
  assert.equal(page.frame.rasterized, false)
  const dir = await mkdtemp(join(tmpdir(), 'vein-document-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'big.html')
  await writeFile(path, '<a href="/">x</a>'.repeat(4097))
  await assert.rejects(readDocument(path, ['links']), /link limit/)
  await writeFile(path, '<p>' + '&amp;'.repeat(720000) + '</p>')
  await assert.rejects(readDocument(path, ['html', 'markdown']), /export budget/)
})
test('full-page PNG and PDF retain media queries, viewport state and clipped bounds', async () => {
  const page = new Session(
    '<style>body{margin:0}main{height:180px;background:red;overflow:hidden}@media(min-height:120px){main{background:blue}}</style><main><div style="height:5000px"></div></main>',
    'about:blank',
    200,
    100,
  )
  const before = page.observe()
  const image = await loadImage(page.capture({ fullPage: true }))
  assert.deepEqual([image.width, image.height], [200, 180])
  const ctx = createCanvas(200, 180).getContext('2d')
  ctx.drawImage(image, 0, 0)
  assert.deepEqual([...ctx.getImageData(20, 160, 1, 1).data], [255, 0, 0, 255])
  const pdf = page.capture({ fullPage: true, format: 'pdf' }).toString('latin1')
  assert.match(pdf, /^%PDF-/)
  assert.match(pdf, /\/MediaBox\s*\[0 0 150 135\]/)
  assert.match(pdf, /\/Image\b/)
  assert.match(pdf, /%%EOF\s*$/)
  assert.equal(page.frame.rasterized, false)
  assert.equal(page.capture().readUInt32BE(20), 100)
  assert.deepEqual(page.observe(), before)
  assert.throws(() => page.capture({ format: 'js' }), /invalid capture/)
  const large = new Session('<main style="height:5000px"></main>')
  assert.throws(() => large.capture({ fullPage: true }), /exceeds 4096/)
  assert.ok(large.frame.png().length)
})
test('CLI saves readable Markdown, PNG and PDF and refuses overwrites', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'vein-export-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'source.html')
  await writeFile(path, '<h1>Directory</h1>')
  for (const [cmd, prefix] of [
    ['markdown', '# Directory'],
    ['pdf', '%PDF-'],
    ['screenshot', '\x89PNG'],
  ]) {
    const out = join(dir, cmd)
    const args = [cmd, path, '--out', out]
    const result = JSON.parse((await run(...args)).stdout)
    assert.equal(result.out, out)
    const bytes = await readFile(out)
    assert.ok(bytes.toString('latin1').startsWith(prefix))
    await assert.rejects(run(...args), /Choose a new output/)
    assert.deepEqual(await readFile(out), bytes)
  }
})
