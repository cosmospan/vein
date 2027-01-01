// A checked, static HTTP comparison. No vendor code is used by Vein.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { hash, randomBytes } from 'node:crypto'
import { cpus, release } from 'node:os'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { tree, read } from './bench-memory.mjs'

const rounds = Number(process.env.BENCH_RUNS || 20)
assert(Number.isInteger(rounds) && rounds >= 1 && rounds <= 20)
const blood = process.env.BENCH_BLOOD === '1'
const nodeFlags =
  process.env.BENCH_COMPACT === '1' ? ['--optimize-for-size', '--max-semi-space-size=1'] : []
const width = 800,
  height = 600
const ids = Array.from({ length: 32 }, (_, i) => String(i).padStart(2, '0'))
const color = (id) => [40 + Number(id) * 6, 58, 92]
const sentence = 'The library opens at nine on Monday.'
const html = (id) =>
  '<!doctype html><meta charset=utf-8><title>Dispatch ' +
  id +
  '</title><div style="height:24px;background:#' +
  Buffer.from(color(id)).toString('hex') +
  '"></div><h1>Dispatch ' +
  id +
  '</h1><p>' +
  sentence +
  '</p>'
const hits = new Map()
const origin = createServer((req, res) => {
  const id = req.url.slice(1)
  if (!ids.includes(id)) return res.writeHead(404).end()
  hits.set(id, (hits.get(id) || 0) + 1)
  res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(html(id))
})
const command = (bin, ...args) => execFileSync(bin, args, { encoding: 'utf8' }).trim()
const report = {
  revision: command('git', 'rev-parse', 'HEAD'),
  node: process.version,
  nodeFlags,
  platform: process.platform,
  arch: process.arch,
  kernel: release(),
  cpu: cpus()[0].model,
  quota: read('/sys/fs/cgroup/cpu.max'),
  blood: blood ? command('blood-browser', '--version') : undefined,
  rounds,
  width,
  height,
  pages: ids.length,
  fixture: html('00'),
  checks: {},
  trials: [],
  errors: [],
}
mkdirSync('build', { recursive: true })
const dir = mkdtempSync('build/service-')
const clients = []
function launch(bin, args, env = {}) {
  const child = spawn(bin, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  const client = { child }
  clients.push(client)
  const lines = createInterface({ input: child.stdout })
  const log = createInterface({ input: child.stderr })
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('service startup timed out')), 30000)
    function ready(line) {
      if (client.ready) return
      let parsed
      try {
        parsed = JSON.parse(line)
      } catch {
        return
      }
      if (!parsed.url && parsed.event !== 'listening') return
      client.ready = true
      clearTimeout(timeout)
      resolve(Object.assign(client, parsed))
    }
    lines.on('line', ready)
    log.on('line', ready)
    child.once('error', fail)
    child.once('exit', (code) => fail(Error('service exited ' + code)))
    function fail(err) {
      clearTimeout(timeout)
      reject(err)
    }
  })
}
async function start() {
  origin.listen(0, '127.0.0.1')
  await once(origin, 'listening')
  const urls = Object.fromEntries(
    ids.map((id) => [id, 'http://127.0.0.1:' + origin.address().port + '/' + id]),
  )
  writeFileSync(dir + '/pages.json', JSON.stringify(urls))
  const vein = await launch(process.execPath, [...nodeFlags, 'cli.mjs', 'batch', dir + '/pages.json'])
  vein.name = 'vein'
  if (blood) {
    const probe = createServer()
    probe.listen(0, '127.0.0.1')
    await once(probe, 'listening')
    const port = probe.address().port
    await new Promise((resolve) => probe.close(resolve))
    const token = randomBytes(32).toString('hex')
    const service = await launch(
      'blood-browser',
      ['serve', '--port', String(port), '--workers', '4', '--allow-private-networks'],
      { BLOOD_BROWSER_TOKEN: token },
    )
    Object.assign(service, { name: 'blood-browser', token, url: 'http://127.0.0.1:' + port })
  }
  for (const client of clients) {
    report.checks[client.name] = {}
    client.request = async (op, id) => {
      const input =
        client === vein
          ? op === 'markdown'
            ? { id }
            : { id, width, height }
          : { url: urls[id], width, height, scale: 1, wait_until: 'load' }
      const res = await fetch(client.url + '/v1/' + op, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + client.token },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(30000),
      })
      const bytes = Buffer.from(await res.arrayBuffer())
      assert.equal(res.status, 200)
      assert.equal(
        res.headers.get('content-type')?.split(';')[0],
        op === 'markdown' ? 'text/markdown' : 'image/png',
      )
      if (client === vein) report.backend = res.headers.get('x-vein-backend')
      return bytes
    }
  }
}
async function check(client, op, id, bytes) {
  if (op === 'markdown') {
    assert.equal(bytes.toString().trim().replace(/\s+/g, ' '), '# Dispatch ' + id + ' ' + sentence)
    return
  }
  const checks = report.checks[client.name]
  const digest = hash('sha256', bytes)
  if (checks[id]) return assert.equal(digest, checks[id])
  const image = await loadImage(bytes)
  assert.equal(image.width, width)
  assert.equal(image.height, height)
  const ctx = createCanvas(width, height).getContext('2d')
  ctx.drawImage(image, 0, 0)
  assert.deepEqual([...ctx.getImageData(24, 16, 1, 1).data], [...color(id), 255])
  const pixels = ctx.getImageData(0, 40, 400, 135).data
  let ink = 0
  for (let j = 0; j < pixels.length; j += 4) if (pixels[j] < 240) ink++
  assert(ink > 1500 && ink < 5000, 'missing or excessive text ink')
  checks[id] = digest
}
function quantile(values, q) {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * q) - 1]
}
async function wave(client, op, c, round) {
  hits.clear()
  const times = [],
    results = []
  const sample = () => tree(client.child.pid)
  let peak = sample()
  const timer = setInterval(() => {
    peak = Math.max(peak, sample())
  }, 25)
  const start = performance.now()
  let next = 0
  try {
    await Promise.all(
      Array.from({ length: c }, async () => {
        while (next < ids.length) {
          const id = ids[(next++ + round) % ids.length]
          const t = performance.now()
          try {
            const bytes = await client.request(op, id)
            times.push(performance.now() - t)
            results.push({ id, bytes })
          } catch (e) {
            report.errors.push({ engine: client.name, op, c, round, id, error: e.message })
          }
        }
      }),
    )
  } finally {
    clearInterval(timer)
  }
  const ms = performance.now() - start
  peak = Math.max(peak, sample())
  // Keep decoding and equality checks outside the request timer.
  for (const { id, bytes } of results) {
    try {
      assert.equal(hits.get(id), 1, 'expected exactly one source read')
      await check(client, op, id, bytes)
    } catch (e) {
      report.errors.push({ engine: client.name, op, c, round, id, error: e.message })
    }
  }
  if (round)
    report.trials.push({
      engine: client.name,
      op,
      c,
      round,
      ms,
      peakMiB: peak || null,
      p50: quantile(times, 0.5),
      p95: quantile(times, 0.95),
      perSecond: (1000 * results.length) / ms,
    })
  if (report.errors.length) throw Error('invalid wave: ' + JSON.stringify(report.errors[0]))
}
try {
  await start()
  const cells = [
    ['screenshot', 1],
    ['screenshot', 16],
    ['markdown', 1],
    ['markdown', 16],
  ]
  for (let i = 0; i <= rounds; i++) {
    for (const [op, c] of cells) {
      for (const client of i % 2 ? clients : clients.toReversed()) await wave(client, op, c, i)
    }
    if (i % 5 === 0) console.log(i ? 'Round ' + i : 'Verified warmup')
  }
  report.summary = []
  for (const [op, c] of cells)
    for (const { name } of clients) {
      const rows = report.trials.filter((r) => r.op === op && r.engine === name && r.c === c)
      function median(key) {
        const v = rows.map((r) => r[key]).sort((a, b) => a - b)
        if (v.includes(null)) return null
        return (v[Math.floor(v.length / 2)] + v[Math.floor((v.length - 1) / 2)]) / 2
      }
      report.summary.push({
        engine: name,
        op,
        c,
        p50: median('p50'),
        p95: median('p95'),
        perSecond: median('perSecond'),
        peakMiB: median('peakMiB'),
      })
    }
  console.table(report.summary)
} finally {
  for (const { child } of clients) child.kill()
  origin.close()
  origin.closeAllConnections()
  writeFileSync('build/service-bench.json', JSON.stringify(report, null, 2) + '\n')
  rmSync(dir, { recursive: true, force: true })
}
