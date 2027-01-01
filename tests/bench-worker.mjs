import { catalog, viewports } from './bench-catalog.mjs'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
const [engine, base, count] = process.argv.slice(2)
const rows = []
const now = () => performance.now()
let browser, service, load, version, backend, core, retain, snapshots
function memory() {
  global.gc()
  global.gc()
  const { heapUsed, arrayBuffers, rss } = process.memoryUsage()
  return { heapUsed, arrayBuffers, rss }
}
async function measure(name, n, fn, prepare, verify) {
  const samples = []
  const start = now()
  for (let i = 0; i < n; i++) {
    const input = prepare?.(i)
    const t = now()
    const result = fn(i, input)
    if (result?.then) await result
    samples.push(now() - t)
    verify?.(i, result)
  }
  const ms = prepare || verify ? samples.reduce((sum, value) => sum + value, 0) : now() - start
  const rssMiB = process.memoryUsage().rss / 1048576
  samples.sort((a, b) => a - b)
  rows.push({
    name,
    n,
    ms,
    p50: samples[Math.ceil(n * 0.5) - 1],
    p95: samples[Math.ceil(n * 0.95) - 1],
    perSec: (n * 1000) / ms,
    driverMiB: rssMiB,
  })
}
async function vein() {
  const root = engine === 'base' ? process.env.BENCH_BASE : '.'
  if (!root) throw Error('Set BENCH_BASE to built baseline checkout')
  const mod = (name) => import(pathToFileURL(resolve(root, 'lib', name + '.mjs')))
  const { Session, parseDoc, staticPage, scope, readSource } = await mod('session')
  backend = (await mod('core')).backend || 'native'
  version =
    engine === 'base' ? process.env.BENCH_REV || 'baseline' : readFileSync('VERSION', 'utf8').trim()
  const guard = await scope(base)
  load = async (url) => {
    const s = new Session(await readSource(new URL(url), guard), url)
    const a = s.doc.querySelector('a')
    return [a.textContent, a.getAttribute('href'), ...s.frame.elements.get(a).box]
  }
  retain = async () => {
    const { hash } = await import('node:crypto')
    const pages = []
    const make = (i) =>
      new Session(
        '<style>body{margin:0}p{line-height:20px;margin:0}</style><p>Page ' +
          i +
          ' ' +
          'layout text '.repeat(30000) +
          '</p><a href="/next">Continue</a>',
        'retained',
        640,
        400,
      )
    // Warm font loading and the PNG encoder separately from retained pages.
    make(0).frame.png()
    const before = memory()
    await measure('retain', 24, (i) => {
      const s = make(i)
      assert.equal(s.frame.rasterized, false)
      const [link] = s.observe().controls
      assert.equal(link.name, 'Continue')
      assert.ok(link.box[1] > 400)
      pages.push(s)
    })
    const after = memory()
    // Force every retained session to remain live through the second sample.
    const png = pages.map((s) => hash('sha256', s.frame.png(), 'hex'))
    assert.equal(new Set(png).size, pages.length)
    return { sessions: pages.length, wordsPerParagraph: 60002, before, after, png }
  }
  snapshots = async () => {
    const { hash } = await import('node:crypto')
    const html = readFileSync('examples/directory.html', 'utf8')
    const width = 2560,
      height = 1440
    const make = (i) =>
      new Session(html.replaceAll('Package index', 'Directory ' + i), 'capture', width, height)
    make(-1).frame.png()
    const pages = [],
      png = []
    const before = memory()
    // Only time the export. Check each returned image outside the timed
    // interval, keeping the session but releasing the caller's PNG buffer.
    const exportFrame = (i) => pages[i].frame.png()
    await measure(
      'firstPNG',
      12,
      exportFrame,
      (i) => pages.push(make(i)),
      (i, bytes) => {
        assert.equal(bytes.readUInt32BE(16), width)
        assert.equal(bytes.readUInt32BE(20), height)
        png.push(hash('sha256', bytes))
      },
    )
    assert.equal(new Set(png).size, pages.length)
    const after = memory()
    const last = pages.length - 1
    await measure(
      'repeatLargePNG',
      12,
      () => exportFrame(last),
      undefined,
      (_, bytes) => {
        assert.equal(hash('sha256', bytes), png[last])
      },
    )
    // Revisit the other frames after sampling to prove they stayed live.
    await measure('revisitPNG', pages.length, exportFrame, undefined, (i, bytes) => {
      assert.equal(hash('sha256', bytes), png[i])
    })
    return { width, height, sessions: pages.length, before, after, png }
  }
  core = async () => {
    const html = readFileSync('examples/directory.html', 'utf8')
    const fields = { title: 'h1', names: { selector: 'article h2', all: true } }
    const s = new Session(html)
    const { render } = await mod('render')
    const { paint } = await mod('core')
    const pixels = new Uint32Array(1280 * 800),
      cmd = Int32Array.of(5, 5, 700, 300, 10, 0, 0, 255),
      state = new Int32Array(13),
      damage = new Uint32Array(1000)
    const ops = {
      parse: () => parseDoc(html),
      static: () => staticPage(html, 'fixture', fields),
      layout: () => render(s.doc),
      observe: () => s.observe(),
      extract: () => s.extract(fields),
      paint: () => assert.equal(paint(pixels, cmd, state, damage, 1280, 800, 0xffffff, 1), 1000),
      capture: () => new Session(html).frame.png(),
      repeatPNG: () => s.frame.png(),
      encode: () => s.frame.canvas.toBuffer('image/png', { compressionLevel: 1, filters: 8 }),
    }
    for (const [key, fn] of Object.entries(ops)) {
      for (let j = 0; j < 3; j++) fn()
      await measure(key, ['capture', 'repeatPNG', 'encode'].includes(key) ? 12 : 100, fn)
    }
    // Same live DOM and full observation on both revisions. The old API
    // needs a manual refresh after setting viewport dimensions.
    const page = new Session(catalog)
    const controls = (s) => s.observe().controls.map((c) => c.box)
    const expected = viewports.map((width) => controls(new Session(catalog, 'about:blank', width, 800)))
    for (const boxes of expected) {
      assert.equal(boxes.length, 120)
      assert.ok(boxes.at(-1)[1] > 800)
    }
    assert.notDeepEqual(expected[0], expected[1])
    const resize = (i, session = page) => {
      const index = i % viewports.length
      const width = viewports[index]
      let boxes
      if (session.resize) boxes = session.resize(width, 800).controls.map((c) => c.box)
      else {
        session.W = width
        session.refresh()
        boxes = controls(session)
      }
      assert.deepEqual(boxes, expected[index])
    }
    await measure('firstResize', 1, resize)
    resize(1)
    resize(2)
    await measure('reflow', 24, resize)
    // Include parse and initial layout so moving work to construction
    // cannot manufacture a win for a typical three-width inspection.
    await measure('threeWidths', 12, () => {
      const session = new Session(catalog, 'about:blank', viewports[0], 800)
      assert.deepEqual(controls(session), expected[0])
      resize(1, session)
      resize(2, session)
    })
    // Separately sample the first viewport change of independent sessions
    // in a warm worker. Exclude setup, include every control assertion.
    await measure(
      'freshResize',
      16,
      (_, session) => resize(0, session),
      () => new Session(catalog),
    )
  }
}
async function external() {
  const { chromium, firefox } = await import('playwright')
  if (engine === 'chromium' || engine === 'firefox') {
    browser = await (engine === 'chromium' ? chromium : firefox).launch()
    version = browser.version()
  } else {
    const args = new Map([
      ['obscura', ['--allow-private-network']],
      ['blood-browser', ['--cdp']],
      ['lightpanda', []],
    ]).get(engine)
    if (!args) throw Error('Unknown engine ' + engine)
    const portServer = createServer().listen(0, '127.0.0.1')
    await once(portServer, 'listening')
    const port = String(portServer.address().port)
    portServer.close()
    await once(portServer, 'close')
    service = spawn(engine, ['serve', ...args, '--port', port], { stdio: ['ignore', 'ignore', 'pipe'] })
    let log = ''
    service.stderr.on('data', (chunk) => {
      log = (log + chunk).slice(-1024)
    })
    const endpoint = 'http://127.0.0.1:' + port
    for (let i = 0; i < 300; i++) {
      if (service.exitCode !== null) throw Error(log)
      try {
        if ((await fetch(endpoint + '/json/version', { signal: AbortSignal.timeout(500) })).ok) break
      } catch {}
      await sleep(20)
    }
    browser = await chromium.connectOverCDP(endpoint, { timeout: 10000 })
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  load = async (url) => {
    await page.goto(url, { waitUntil: 'load', timeout: 10000 })
    return page.evaluate(() => {
      const a = document.querySelector('a')
      const r = a.getBoundingClientRect()
      return [a.textContent, a.getAttribute('href'), r.x, r.y, r.width, r.height]
    })
  }
}
try {
  if (['vein', 'wasm', 'base'].includes(engine)) await vein()
  else await external()
  let next = '/0'
  async function check(i) {
    const actual = await load(base + next)
    assert.deepEqual(actual, ['Record ' + i, '/' + (i + 1), 12, 12, 160, 32])
    next = actual[1]
  }
  await measure('first', 1, () => check(0))
  process.send({ ready: true })
  await measure('crawl', +count, (i) => check(i + 1))
  process.send({ crawled: true })
  if (core && process.env.BENCH_CORE !== '0') await core()
  const retained = retain && process.env.BENCH_RETAIN === '1' ? await retain() : undefined
  const captures = snapshots && process.env.BENCH_PNG === '1' ? await snapshots() : undefined
  process.send({ version, backend, rows, retained, captures })
} finally {
  await browser?.close().finally(() => service?.kill())
  service?.kill()
}
