import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { crawl } from '../lib/crawl.mjs'
import { run } from '../lib/run.mjs'
import { readSource, scope } from '../lib/source.mjs'
const page = 'examples/directory.html'
const cmd = async (...args) =>
  JSON.parse(
    (await promisify(execFile)(process.execPath, ['cli.mjs', ...args], { timeout: 18000 })).stdout,
  )
test('invalid resume data fails before any checkpoint rewrite', async (t) => {
  const checkpoint = join(await work(t), 'state.json')
  const fields = { title: 'h1' }
  await crawl(page, fields, { checkpoint, batch: 1 })
  const saved = await readFile(checkpoint, 'utf8')
  const resume = () => crawl(page, fields, { checkpoint, resume: true })
  for (const change of [
    (x) => (x.queue[0].url += '#fragment'),
    (x) => (x.queue[0].url = 'https://example.org/'),
    (x) => (x.queue[0].url = x.records[0].source),
    (x) => (x.queue[0].depth = -1),
    (x) => (x.queue[0].depth = 4),
    (x) => (x.skipped.depth = -1),
    (x) => (x.records[0].complete = false),
    (x) => (x.records[0].evidence.title.snapshot = 'other'),
    (x) => (x.records[0].data = {}),
    (x) => (x.failures = 'no'),
    (x) => (x.records = x.queue = []),
    null,
  ]) {
    const state = JSON.parse(saved)
    if (change) change(state)
    const raw = change ? JSON.stringify(state) : '{'
    await writeFile(checkpoint, raw)
    await assert.rejects(resume(), /invalid checkpoint/)
    assert.equal(await readFile(checkpoint, 'utf8'), raw)
  }
  await writeFile(checkpoint, saved)
  assert.equal((await resume()).complete, true)
})

test('growing the URL buffer preserves scope, duplicate and limit decisions across batches', async (t) => {
  const dir = await work(t)
  const start = join(dir, 'start.html'),
    checkpoint = join(dir, 'saved')
  const links = Array.from(
    { length: 45 },
    (_, i) => '<a href="page.html?i=' + i + '#part">Next</a>',
  ).join('')
  await writeFile(start, '<base href="./"><h1>Start</h1>' + links + links)
  await writeFile(join(dir, 'page.html'), '<h1>End</h1><a href="start.html">Start</a>')
  const opts = { checkpoint, pages: 41 }
  const first = await crawl(start, { title: 'h1' }, { ...opts, batch: 1 })
  assert.equal(first.queue.length, 40)
  assert.deepEqual(first.skipped, { scope: 0, depth: 0, duplicate: 40, limit: 10 })
  const last = await crawl(start, { title: 'h1' }, { ...opts, resume: true })
  assert.equal(last.records.length, 41)
  assert.equal(last.skipped.duplicate, 80)
  assert.equal(last.complete, false)
})

test('CLI rejects unused options before opening files or starting stdio', async () => {
  await assert.rejects(cmd('observe', page, '--resume'), /does not accept --resume/)
  await assert.rejects(cmd('mcp', page, '--job', 'unread'), /does not accept --job/)
  await assert.rejects(run(page, { waitFor: '' }), /waitFor/)
})

test('static field validation runs before reads or checkpoint creation', async (t) => {
  const dir = await work(t)
  const missing = join(dir, 'missing.html')
  const checkpoint = join(dir, 'checkpoint')
  const job = join(dir, 'fields.json')
  for (const fields of [
    {},
    { '': 'h1' },
    { ['x'.repeat(129)]: 'h1' },
    { a: { selector: ' ', all: false } },
    { a: { selector: 'h1', attr: null } },
    { a: { selector: 'h1', all: null } },
    { a: { selector: 'h1', extra: true } },
    { a: 'x'.repeat(257) },
  ]) {
    await assert.rejects(crawl(missing, fields, { checkpoint }), /field|selector|attribute/)
  }
  await assert.rejects(readFile(checkpoint), /ENOENT/)
  await writeFile(job, JSON.stringify({ fields: { a: { selector: 'h1', all: null } } }))
  await assert.rejects(cmd('extract', missing, '--job', job), /invalid field/)
  await writeFile(job, JSON.stringify({ fields: { a: 'h1' }, engine: 'chromium' }))
  await assert.rejects(cmd('extract', missing, '--job', job), /engine/)
})

async function work(t) {
  const dir = await mkdtemp(join(tmpdir(), 'vein-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
test('Vein rejects engine selection in API calls, CLI flags and job files', async (t) => {
  const missing = 'examples/does-not-exist.html'
  await assert.rejects(run(missing, {}, 'chromium'), /engine selection is unsupported/)
  await assert.rejects(cmd('observe', missing, '--engine', 'firefox'), /Unknown option.*engine/i)
  const job = join(await work(t), 'invalid.json')
  await writeFile(job, JSON.stringify({ engine: 'chromium', fields: { heading: 'h1' } }))
  await assert.rejects(cmd('extract', missing, '--job', job), /unrecognized_keys/)
  const { stdout } = await promisify(execFile)(process.execPath, ['cli.mjs', '--help'])
  assert.doesNotMatch(stdout, /--engine/)
})
test('native CLI verifies expected geometry, writes a PNG and rejects accidental overwrite', async (t) => {
  const path = join(await work(t), 'frame.png')
  const r = await cmd('run', page, '--job', 'examples/job.json', '--out', path)
  assert.equal(r.action.status, 'verified')
  assert.deepEqual(r.action.placement.expectedOrigin, [896, 224])
  const mismatch = join(await work(t), 'strict.json')
  await writeFile(
    mismatch,
    JSON.stringify({
      click: 'button',
      expect: { selector: '#menu', below: true, gap: 9, tolerance: 0 },
    }),
  )
  await assert.rejects(cmd('run', page, '--job', mismatch), (error) => {
    assert.equal(error.code, 2)
    const { action } = JSON.parse(error.stdout)
    assert.equal(action.status, 'placement_mismatch')
    assert.deepEqual(action.placement, {
      edge: 'right',
      tolerance: 0,
      expectedGap: 9,
      observedGap: 8,
      expectedOrigin: [896, 225],
      delta: [0, -1],
    })
    return true
  })

  assert.equal((await readFile(path)).subarray(1, 4).toString(), 'PNG')
  await assert.rejects(cmd('render', page, '--out', path), /EEXIST/)
  const observation = await cmd('observe', page)
  assert.equal(observation.controls[0].name, 'Categories')
  assert.equal((await cmd('extract', page, '--job', 'examples/fields.json')).data.names.length, 4)
})
test('stdio MCP client connects, clicks once, inspects evidence and captures the same scene', async () => {
  const c = new Client({ name: 'vein-test', version: '1.0.0' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve('cli.mjs'), 'mcp', page],
  })
  try {
    await c.connect(transport)
    assert.deepEqual((await c.listTools()).tools.map((x) => x.name).sort(), [
      'act',
      'capture',
      'doctor',
      'extract',
      'observe',
      'read',
      'resize',
    ])
    const call = async (name, args = {}) => {
      const r = await c.callTool({ name, arguments: args })
      assert.ok(!r.isError, r.content[0].text)
      return JSON.parse(r.content[0].text)
    }
    const view = await call('observe')
    assert.match(view.backend, /^(wasm|native)$/)
    const diagnostic = await call('doctor')
    assert.equal(diagnostic.backend, view.backend)
    assert.equal(diagnostic.hitTest, true)
    assert.equal(diagnostic.resize, true)
    assert.deepEqual(await call('observe'), view)
    const ref = view.controls[0].ref
    const invalid = await c.callTool({
      name: 'act',
      arguments: { ref, expect: { selector: '#menu', gap: 8 } },
    })
    assert.equal(invalid.isError, true)
    assert.equal((await call('observe')).snapshot, view.snapshot)
    const click = await call('act', {
      ref,
      expect: { selector: '#menu', below: true, gap: 8, tolerance: 0 },
    })
    assert.deepEqual(click.placement.delta, [0, 0])
    assert.equal(click.placement.tolerance, 0)
    assert.equal(click.status, 'verified')
    assert.equal((await call('act', { ref })).status, 'stale_ref')
    const result = await call('extract', { fields: { category: '#menu h3' } })
    assert.equal(result.data.category, 'Categories')
    assert.equal(result.snapshot, click.snapshot)
    const doc = await call('read', { formats: ['text', 'links'] })
    assert.equal(doc.snapshot, click.snapshot)
    assert.match(doc.data.text, /Categories/)
    const pdf = await c.callTool({ name: 'capture', arguments: { format: 'pdf', fullPage: true } })
    assert.equal(pdf.content[0].resource.mimeType, 'application/pdf')
    assert.ok(pdf.content[0].resource.blob.startsWith('JVBER'))
    const invalidSize = await c.callTool({ name: 'resize', arguments: { width: 0, height: 800 } })
    assert.equal(invalidSize.isError, true)
    assert.equal((await call('observe')).snapshot, click.snapshot)
    const resized = await call('resize', { width: 900, height: 600 })
    assert.deepEqual(resized.viewport, { width: 900, height: 600 })
    assert.equal(resized.controls[0].box[0], 744)
    assert.equal(
      (
        await call('act', {
          ref: (await call('observe')).controls[0].ref,
          expect: { selector: '#menu' },
        })
      ).status,
      'not_visible',
    )
    const img = await c.callTool({ name: 'capture', arguments: {} })
    assert.equal(img.content[0].mimeType, 'image/png')
    assert.ok(img.content[0].data.startsWith('iVBOR'))
    const png = Buffer.from(img.content[0].data, 'base64')
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [900, 600])
  } finally {
    await c.close()
  }
})
test('crawl checkpoint survives process exit, loops and repeat resume', async (t) => {
  const checkpoint = join(await work(t), 'state.json')
  const a = ['crawl', page, '--job', 'examples/fields.json', '--checkpoint', checkpoint]
  const first = await cmd(...a, '--batch', '1')
  assert.equal(first.records.length, 1)
  assert.equal(first.finished, false)
  const end = await cmd(...a, '--resume')
  assert.equal(end.records.length, 2)
  assert.equal(end.complete, true)
  assert.equal(end.skipped.duplicate, 1)
  assert.equal(end.records[1].data.names[0], 'Signal')
  assert.deepEqual(await cmd(...a, '--resume'), end)
  await assert.rejects(cmd(...a, '--resume', '--depth', '2'), /mismatch/)
})
test('file crawl keeps symlinks outside source root, respects page and depth budgets', async (t) => {
  const dir = await work(t)
  await symlink(resolve(page), join(dir, 'other.html'))
  const start = join(dir, 'start.html')
  await writeFile(
    start,
    '<h1>A</h1><a href="other.html">outside</a><a href="b.html">B</a><a href="b.html#news">also B</a>',
  )
  await writeFile(join(dir, 'b.html'), '<h1>B</h1>')
  const first = await crawl(start, { h: 'h1' }, { pages: 1 })
  assert.equal(first.records.length, 1)
  assert.equal(first.skipped.scope, 1)
  assert.equal(first.skipped.limit, 2)
  assert.equal(first.complete, false)
  const second = await crawl(start, { h: 'h1' }, { depth: 0 })
  assert.equal(second.skipped.depth, 2)
  const end = await crawl(start, { h: 'h1' })
  assert.deepEqual(
    end.records.map((r) => r.data.h),
    ['A', 'B'],
  )
  assert.equal(end.skipped.duplicate, 1)
})
test('network crawl reports redirects and failed pages without leaving the selected origin', async (t) => {
  const requests = []
  const server = createServer((req, res) => {
    requests.push(req.url)
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/unwanted' })
      res.end()
      return
    }
    if (req.url === '/fail') {
      res.writeHead(503)
      res.end()
      return
    }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end(
      req.url === '/'
        ? '<h1>Index</h1><a href="/b">B</a><a href="/redirect">C</a><a href="/fail">D</a><a href="https://example.invalid/">remote</a>'
        : '<h1>Detail</h1>',
    )
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/'
  const data = await crawl(url, { h: 'h1' })
  assert.deepEqual(requests, ['/', '/b', '/redirect', '/fail'])
  assert.equal(data.complete, false)
  assert.equal(data.skipped.scope, 1)
  assert.equal(data.failures.length, 2)
  assert.deepEqual(
    data.records.map((r) => r.data.h),
    ['Index', 'Detail'],
  )
})
test(
  '1,000 local pages produce 1,000 unique records despite duplicate links',
  { timeout: 90000 },
  async (t) => {
    const dir = await work(t)
    const link = (i) => '<a href="' + i + '.html">Next</a><a href="' + i + '.html#id">Same</a>'
    const count = 1000
    for (let i = 0; i < count; i += 25) {
      await Promise.all(
        Array.from({ length: 25 }, (_, j) => {
          const k = i + j
          return writeFile(
            join(dir, k + '.html'),
            '<h1>Record ' +
              k +
              '</h1>' +
              [2 * k + 1, 2 * k + 2]
                .filter((x) => x < count)
                .map(link)
                .join('') +
              link(0),
          )
        }),
      )
    }
    const result = await crawl(join(dir, '0.html'), { title: 'h1' }, { pages: count, depth: 10 })
    assert.equal(result.complete, true)
    assert.equal(result.records.length, count)
    assert.equal(result.skipped.duplicate, 2999)
    assert.deepEqual(
      result.records.map((r) => r.data.title),
      Array.from({ length: count }, (_, i) => 'Record ' + i),
    )
  },
)

test('doctor and Node entry point select Blood backends and honor scene dimensions', async () => {
  const { backend, run } = await import('../index.mjs')
  const info = await cmd('doctor')
  const { doctor } = await import('../index.mjs')
  assert.deepEqual(doctor(), info)
  assert.equal(info.resize, true)
  assert.equal(info.hitTest, true)
  assert.equal(info.scripts, false)
  assert.equal(info.png, true)
  assert.equal(info.ok, true)
  assert.equal(info.backend, backend)
  const view = await cmd('observe', page, '--width', '900', '--height', '600')
  const r = await run(page, { viewport: { width: 900, height: 600 } })
  assert.deepEqual(view.controls[0].box, r.controls[0].box)
  assert.equal(r.controls[0].box[0], 744)
  await assert.rejects(run(page, { viewport: { width: 4097, height: 1 } }))
  const exec = promisify(execFile)
  const invoke = (value) =>
    exec(process.execPath, ['cli.mjs', 'doctor'], { env: { ...process.env, VEIN_BACKEND: value } })
  assert.equal(JSON.parse((await invoke('wasm')).stdout).backend, 'wasm')
  await assert.rejects(invoke('other'), /VEIN_BACKEND/)
})

test('network reads preserve split UTF-8, decompress HTML and bound decoded bytes', async (t) => {
  const { gzipSync, deflateSync, brotliCompressSync } = await import('node:zlib')
  const input = Buffer.from('<h1>→</h1>')
  const over = Buffer.alloc(4194305, 65)
  const cancelled = Promise.withResolvers()
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    switch (req.url) {
      case '/split':
        res.write(input.subarray(0, 5))
        setTimeout(() => res.end(input.subarray(5)), 10)
        return
      case '/large':
        res.once('close', cancelled.resolve)
        res.write(over)
        return
      case '/limit':
        return res.end(over.subarray(1))
      case '/empty':
        return res.writeHead(204).end()
      case '/fake':
        res.setHeader('Content-Type', 'text/html-invalid')
        return res.end(input)
      case '/upgrade':
        return res.writeHead(101, { Connection: 'Upgrade', Upgrade: 'test' }).end()
      case '/wrong':
        res.setHeader('Content-Type', 'application/json')
        return res.end('{}')
      case '/truncated':
        res.setHeader('Content-Length', input.length + 1)
        res.write(input)
        return setTimeout(() => res.destroy(), 10)
      case '/compressed':
        res.setHeader('Content-Encoding', 'gzip')
        return res.end(gzipSync(over))
      case '/bad':
        res.setHeader('Content-Encoding', 'gzip')
        return res.end(input)
      case '/stacked':
        res.setHeader('Content-Encoding', 'gzip, br')
        return res.end(brotliCompressSync(gzipSync(input)))
      default: {
        const encoding = req.url.slice(1)
        res.setHeader('Content-Encoding', encoding)
        const encode = { gzip: gzipSync, br: brotliCompressSync, deflate: deflateSync }[encoding]
        res.end(encode ? encode(input) : input)
      }
    }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const base = new URL('http://127.0.0.1:' + server.address().port)
  const guard = await scope(base)
  const read = (path) => readSource(new URL(path, base), guard)
  for (const path of ['split', 'gzip', 'br', 'deflate', 'stacked', 'identity'])
    assert.equal(await read(path), input.toString())
  assert.equal((await read('limit')).length, 4194304)
  await assert.rejects(read('large'), /document budget exceeded/)
  await cancelled.promise
  await assert.rejects(read('compressed'), /document budget exceeded/)
  await assert.rejects(read('empty'), /expected HTML body/)
  await assert.rejects(read('wrong'), /expected HTML/)
  await assert.rejects(read('fake'), /expected HTML/)
  await assert.rejects(read('upgrade'), /upgrade/)
  await assert.rejects(read('x'.repeat(4096)), /outside origin/)
  await assert.rejects(read('unknown'), /unsupported content encoding/)
  await assert.rejects(read('truncated'))
  await assert.rejects(read('bad'))
  assert.equal(await read('split'), input.toString())
  for (const port of [0, 22, 25, 6000, 10080]) {
    const blocked = new URL('http://127.0.0.1:' + port + '/')
    await assert.rejects(readSource(blocked, await scope(blocked)), /disallowed HTTP URL/)
  }
})

test('plain HTTP viewport requests avoid HTTPS, compression and job dependencies', async (t) => {
  const server = createServer((req, res) => {
    res
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end('<a href="/next" style="display:block;width:150px;height:44px">Next</a>')
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  const block = `
    import { registerHooks } from 'node:module'
    registerHooks({resolve(name, context, next) {
      if (['node:https','node:zlib','zod','@napi-rs/canvas'].includes(name))
        throw Error('Unexpected dependency ' + name)
      return next(name, context)
    }})
  `
  for (const command of ['observe', 'viewports']) {
    const { stdout } = await promisify(execFile)(process.execPath, [
      '--import',
      'data:text/javascript,' + encodeURIComponent(block),
      'cli.mjs',
      command,
      url,
      '--width',
      '390',
    ])
    const result = JSON.parse(stdout)
    assert.deepEqual((result.views?.[0] ?? result).controls[0].box, [8, 8, 150, 44])
  }
})

test('viewports validates all sizes before I/O and reuses one document', async (t) => {
  const missing = 'examples/does-not-exist.html'
  for (const widths of ['0', '390,', '390,4097', '1.5', '1,'.repeat(16) + '2']) {
    await assert.rejects(
      cmd('viewports', missing, '--width', widths),
      (e) => !/ENOENT/.test(e.message) && /width|too_big|too_small/.test(e.message),
    )
  }
  await assert.rejects(cmd('viewports', missing, '--width', '400', '--job', 'x'), /viewports requires/)
  let requests = 0
  const server = createServer((req, res) => {
    requests++
    res
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end('<style>body{margin:0}a{display:block;width:50%;height:30px}</style><a href="/next">Next</a>')
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const result = await cmd(
    'viewports',
    'http://127.0.0.1:' + server.address().port,
    '--width',
    '390,900,1280',
    '--height',
    '420',
  )
  assert.equal(requests, 1)
  assert.match(result.backend, /^(native|wasm)$/)
  assert.deepEqual(
    result.views.map((v) => v.controls[0].box[2]),
    [195, 450, 640],
  )
  assert.ok(result.views.every((v) => v.viewport.height === 420))
  assert.equal(new Set(result.views.map((v) => v.snapshot)).size, 3)
})
