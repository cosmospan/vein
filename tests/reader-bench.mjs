import fs from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn, execFileSync, execFile } from 'node:child_process'
import { join } from 'node:path'
import { cpus, release } from 'node:os'
import { promisify } from 'node:util'
// Public startup fixture from context-dot-dev/blood-browser, bench/main.mjs.
// Standalone CLI wall time to a complete PNG. No browser service or CDP.
import assert from 'node:assert/strict'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { chromium } from 'playwright'
import { hash } from 'node:crypto'
const html =
  '<!doctype html><meta charset=utf-8><title>Local news</title><h1>Local news</h1><p>The library opens at nine on Monday.</p>'
const dir = fs.mkdtempSync('build/local-news-')
console.log(dir)
const server = createServer((req, res) =>
  res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(html),
)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/small'
const clients = { reader: 'build/vein-reader' }
if (process.env.BENCH_READER_ALT) clients.alternate = process.env.BENCH_READER_ALT
if (process.env.BENCH_FULL === '1' || process.env.BENCH_FONTS === '1') clients.full = process.execPath
if (process.env.BENCH_BASE) {
  assert(process.env.BENCH_REV && clients.full, 'Set BENCH_FULL=1 and BENCH_REV for the baseline')
  clients.base = process.execPath
}
if (process.env.BENCH_FONTS === '1') {
  // Compare two explicitly preloaded font catalogs on the same renderer.
  // The ordinary CLI uses on-demand font discovery instead.
  process.env.DISABLE_SYSTEM_FONTS_LOAD = ''
  clients.fonts = process.execPath
}
if (process.env.BENCH_BLOOD === '1') clients['blood-browser'] = 'blood-browser'
const engines = Object.keys(clients)
const stats = {
  html,
  width: 800,
  height: 600,
  revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  baseline: clients.base ? process.env.BENCH_REV : undefined,
  kernel: release(),
  arch: process.arch,
  node: process.version,
  cpu: cpus()[0].model,
  platform: process.platform,
  blood: clients['blood-browser']
    ? execFileSync('blood-browser', ['--version'], { encoding: 'utf8' }).trim()
    : undefined,
  check: {},
  trials: [],
}
async function referenceImage() {
  const browser = await chromium.launch()
  try {
    stats.chrome = browser.version()
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
    await page.goto(url)
    assert.equal(await page.title(), 'Local news')
    return await page.screenshot()
  } finally {
    await browser.close()
  }
}
const reference = await referenceImage().catch((e) => {
  server.close()
  throw e
})
async function pixels(png) {
  const img = await loadImage(png)
  assert.equal(img.width, 800)
  assert.equal(img.height, 600)
  const ctx = createCanvas(800, 600).getContext('2d')
  ctx.drawImage(img, 0, 0)
  const a = ctx.getImageData(0, 0, 800, 600).data
  return new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4)
}
const ref = await pixels(reference)
const ink = (p) => p.reduce((sum, x) => sum + ((x & 255) < 240), 0)
const refInk = ink(ref)
const end = Buffer.from('0000000049454e44ae426082', 'hex')
async function capture(engine, round) {
  const name = engine + '-' + round + '.png',
    dst = dir + '/' + name
  const full = engine === 'full' || engine === 'base'
  const cli = engine === 'base' ? join(process.env.BENCH_BASE, 'cli.mjs') : 'cli.mjs'
  const blood = engine === 'blood-browser'
  const args = blood
    ? ['screenshot', '--width', '800', '--height', '600', '--scale', '1', '-o', dst, url]
    : ['screenshot', url, '--width', '800', '--height', '600', '--out', dst]
  if (full) args.unshift(cli)
  if (engine === 'fonts') args.unshift('--import', './tools/fonts.mjs', 'cli.mjs')
  let png,
    ms,
    pss = 0,
    rss = 0,
    samples = 0
  function inspect() {
    if (png) return
    try {
      const b = fs.readFileSync(dst)
      if (!b.subarray(-12).equals(end)) return
      ms = performance.now() - start
      png = b
    } catch {}
  }
  const watcher = fs.watch(dir, (_, file) => {
    if (file === name) inspect()
  })
  const start = performance.now()
  const child = spawn(clients[engine], args, { stdio: ['ignore', 'ignore', 'inherit'], timeout: 30000 })
  const poll = setInterval(() => {
    if (png) return
    try {
      const data = fs.readFileSync('/proc/' + child.pid + '/smaps_rollup', 'utf8')
      pss = Math.max(pss, Number(data.match(/^Pss:\s*(\d+)/m)[1]) / 1024)
      rss = Math.max(rss, Number(data.match(/^Rss:\s*(\d+)/m)[1]) / 1024)
      samples++
    } catch {}
  }, 5)
  const [exit] = await once(child, 'close').finally(() => {
    clearInterval(poll)
    watcher.close()
  })
  inspect()
  assert.equal(exit, 0)
  assert(png)
  const digest = hash('sha256', png)
  if (round === 0) {
    const p = await pixels(png)
    const identical = p.reduce((n, x, i) => n + (x === ref[i]), 0) / ref.length
    const different = p.reduce((n, x, i) => n + (x !== ref[i]), 0)
    const foreground = p.reduce((n, x, i) => n + (x !== 0xffffffff || ref[i] !== 0xffffffff), 0)
    stats.check[engine] = {
      digest,
      refInk,
      ink: ink(p),
      identical,
      different,
      foreground,
      exactForeground: 1 - different / foreground,
    }
    console.log(engine, stats.check[engine])
    assert(refInk > 100 && identical >= 0.99 && Math.abs(ink(p) / refInk - 1) < 0.25, 'image gate')
    const textArgs = full || engine === 'fonts' ? [cli, 'text', url] : ['text', url]
    let { stdout } = await promisify(execFile)(clients[engine], textArgs, { timeout: 15000 })
    if (full || engine === 'fonts') {
      const doc = JSON.parse(stdout)
      if (stats.fullBackend) assert.equal(stats.fullBackend, doc.backend)
      stats.fullBackend = doc.backend
      stdout = doc.data.text
    }
    assert.equal(stdout.trim().replace(/\s+/g, ' '), 'Local news The library opens at nine on Monday.')
  } else {
    assert.equal(digest, stats.check[engine].digest)
    stats.trials.push({
      engine,
      round,
      ms,
      pss: samples ? pss : null,
      rss: samples ? rss : null,
      samples,
    })
    fs.unlinkSync(dst)
  }
}
try {
  for (let i = 0; i <= 20; i++) {
    for (let j = 0; j < engines.length; j++) await capture(engines[(i + j) % engines.length], i)
  }
  if (clients.fonts) {
    stats.fontDigestMatch = stats.check.full.digest === stats.check.fonts.digest
    assert(stats.fontDigestMatch, 'font subset changed pixels')
  }
  stats.summary = engines.map((engine) => {
    const rows = stats.trials.filter((t) => t.engine === engine)
    const median = (k) => {
      const x = rows.map((t) => t[k]).sort((a, b) => a - b)
      return x.includes(null) ? null : (x[9] + x[10]) / 2
    }
    return {
      engine,
      ms: median('ms'),
      pssMiB: median('pss'),
      rssMiB: median('rss'),
      minSamples: Math.min(...rows.map((t) => t.samples)),
    }
  })
  console.table(stats.summary)
  fs.writeFileSync(
    clients.fonts
      ? 'build/fonts-comparison.json'
      : clients.full
        ? 'build/reader-comparison.json'
        : 'build/reader-bench.json',
    JSON.stringify(stats, null, 2) + '\n',
  )
} finally {
  server.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
