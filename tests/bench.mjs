// Test-only loopback harness. Each trial owns a fresh Node process tree.
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { fork, spawn, execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { cpus, release, totalmem, availableParallelism } from 'node:os'
import { once } from 'node:events'
import { resolve } from 'node:path'
const env = process.env
const engines = (env.BENCH_ENGINES || 'vein').split(',')
const pages = Number(env.BENCH_PAGES || 997)
const fixture = env.BENCH_FIXTURE || 'fixed'
if (!['fixed', 'flow'].includes(fixture)) throw Error('Invalid fixture')
const sizing = fixture === 'flow' ? 'line-height:32px' : 'height:32px'
const runs = Number(env.BENCH_RUNS || 3)
if (![pages, runs].every(Number.isSafeInteger) || pages < 1 || pages > 997 || runs < 1 || runs > 20)
  throw Error('Invalid pages or runs')
const read = (path) => {
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return ''
  }
}
// Some cloud kernels omit task/*/children. Reconstruct from parent PIDs.
function tree(pid) {
  if (process.platform !== 'linux') return 0
  const links = new Map()
  const sizes = new Map()
  for (const key of readdirSync('/proc')) {
    if (!/^\d+$/.test(key)) continue
    const info = read('/proc/' + key + '/status')
    const parent = Number(info.match(/PPid:\s+(\d+)/)?.[1])
    if (!links.has(parent)) links.set(parent, [])
    links.get(parent).push(+key)
    sizes.set(+key, Number(info.match(/VmRSS:\s+(\d+)/)?.[1] || 0))
  }
  const stack = [pid]
  let rss = 0
  while (stack.length) {
    const id = stack.pop()
    rss += sizes.get(id) || 0
    stack.push(...(links.get(id) || []))
  }
  return rss / 1024
}
function revision() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}
const report = {
  machine: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    kernel: release(),
    cpu: cpus()[0].model,
    parallelism: availableParallelism(),
    ramBytes: totalmem(),
    quota: read('/sys/fs/cgroup/cpu.max'),
    memoryLimit: read('/sys/fs/cgroup/memory.max'),
  },
  revision: revision(),
  pages,
  fixture,
  runs,
  engines,
  unsupported: ['Vein JS + XHR + fetch', 'Vein dynamic scripts'],
  trials: [],
}
const server = createServer((req, res) => {
  const id = req.url.slice(1)
  if (!/^\d+$/.test(id)) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(
    '<!doctype html><style>body{margin:0}main{padding:12px}a{display:block;width:160px;' +
      sizing +
      '}</style><main><a href="/' +
      (+id + 1) +
      '">Record ' +
      id +
      '</a></main>',
  )
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
// Each command gets a fresh CLI after the navigation worker shuts down.
// Both revisions see the same local directory fixture. Include process exit.
async function cliTrial(engine, backend, command = 'extract') {
  const root = engine === 'base' ? env.BENCH_BASE : '.'
  const args = [
    resolve(root, 'cli.mjs'),
    command,
    'examples/directory.html',
    ...(command === 'viewports' ? ['--width', '390,900,1280'] : ['--job', 'examples/fields.json']),
  ]
  const start = performance.now()
  const child = spawn(process.execPath, args, {
    env: { ...env, VEIN_BACKEND: backend },
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 30000,
  })
  let output = '',
    peak = 0
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    output += chunk
  })
  const timer = setInterval(() => {
    peak = Math.max(peak, tree(child.pid))
  }, 50)
  try {
    const [code] = await once(child, 'close')
    const ms = performance.now() - start
    assert.equal(code, 0, 'CLI ' + command + ' failed')
    const response = JSON.parse(output)
    if (command === 'viewports') {
      assert.equal(response.backend, backend)
      assert.equal(response.views.length, 3)
      for (const [i, width] of [390, 900, 1280].entries()) {
        const view = response.views[i]
        assert.deepEqual(view.viewport, { width, height: 800 })
        const [button, archive] = view.controls
        assert.equal(button.name, 'Categories')
        assert.equal(button.actionable, true)
        assert.equal(button.box[0] + button.box[2], Math.min(width, 1160))
        assert.equal(archive.name, 'Browse archive →')
        assert.equal(archive.box[2], Math.min(width, 1040))
      }
      assert.equal(new Set(response.views.map((v) => v.snapshot)).size, 3)
    } else {
      assert.equal(response.complete, true)
      assert.equal(response.data.heading, 'Package index')
      assert.deepEqual(response.data.names, ['Viewport', 'Waypoint', 'Ledger', 'Palette'])
    }
    if (response.backend) assert.equal(response.backend, backend)
    return { ms, peakTreeMiB: peak || null }
  } finally {
    clearInterval(timer)
  }
}

async function trial(engine, run) {
  const version = ['obscura', 'blood-browser', 'lightpanda'].includes(engine)
    ? execFileSync(engine, [engine === 'lightpanda' ? 'version' : '--version'], {
        encoding: 'utf8',
        env: { ...env, LIGHTPANDA_DISABLE_TELEMETRY: 'true' },
      }).trim()
    : ''
  const start = performance.now()
  const child = fork(new URL('./bench-worker.mjs', import.meta.url), [engine, base, String(pages)], {
    execArgv: env.BENCH_RETAIN === '1' || env.BENCH_PNG === '1' ? ['--expose-gc'] : process.execArgv,
    env: {
      ...env,
      VEIN_BACKEND:
        engine === 'wasm'
          ? 'wasm'
          : engine === 'vein'
            ? env.VEIN_BACKEND || 'auto'
            : env.BENCH_BASE_BACKEND || 'native',
      LIGHTPANDA_DISABLE_TELEMETRY: 'true',
    },
    timeout: 480000,
  })
  let coldPeak,
    crawlPeak,
    peak = 0,
    coldMs,
    result
  const sample = () => {
    peak = Math.max(peak, tree(child.pid))
  }
  const timer = setInterval(sample, 150)
  child.on('message', (m) => {
    if (m.ready) coldMs = performance.now() - start
    else if (!m.crawled) result = m
    sample()
    if (m.ready) coldPeak = peak
    if (m.crawled) crawlPeak = peak
  })
  const [code] = await once(child, 'exit')
  clearInterval(timer)
  if (code || !result) throw Error(engine + ' failed or timed out')
  return {
    engine,
    run,
    coldMs,
    cli: result.backend && env.BENCH_CLI !== '0' ? await cliTrial(engine, result.backend) : undefined,
    viewports:
      result.backend && env.BENCH_VIEWPORTS === '1'
        ? await cliTrial(engine, result.backend, 'viewports')
        : undefined,
    coldPeakMiB: coldPeak || null,
    crawlPeakMiB: crawlPeak || null,
    peakTreeMiB: peak || null,
    ...result,
    version: version || result.version,
  }
}
mkdirSync('build', { recursive: true })
const output = resolve(env.BENCH_OUT || 'build/bench.json')
try {
  for (let run = 1; run <= runs; run++) {
    for (const engine of run % 2 ? engines : [...engines].reverse()) {
      try {
        const t = await trial(engine, run)
        if (t.captures) {
          const reference = report.trials.find((trial) => trial.captures)
          if (reference)
            assert.deepEqual(t.captures.png, reference.captures.png, 'high-resolution PNG mismatch')
        }
        if (t.retained) {
          const reference = report.trials.find((trial) => trial.retained)
          if (reference)
            assert.deepEqual(t.retained.png, reference.retained.png, 'retained PNG mismatch')
        }
        report.trials.push(t)
        console.log(engine, run, t.version, t.backend || '')
        console.table(
          t.rows.map((r) =>
            Object.fromEntries(
              Object.entries({
                ...r,
                coldMs: r.name === 'first' ? t.coldMs : null,
                treeMiB: r.name === 'first' ? t.coldPeakMiB : r.name === 'crawl' ? t.crawlPeakMiB : null,
              }).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(4) : v]),
            ),
          ),
        )
      } catch (e) {
        report.trials.push({ engine, run, error: e.message })
        console.error(e.message)
        process.exitCode = 1
      }
      writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
    }
  }
} finally {
  server.closeAllConnections()
  server.close()
}
function median(values) {
  if (!values.length || values.some((v) => v == null)) return null
  values.sort((a, b) => a - b)
  const mid = Math.floor(values.length / 2)
  return (values[mid] + values[Math.floor((values.length - 1) / 2)]) / 2
}
report.summary = engines.map((engine) => {
  const trials = report.trials.filter((t) => t.engine === engine && !t.error)
  const stat = (key) => median(trials.map((t) => t.rows.find((row) => row.name === 'crawl')[key]))
  return {
    engine,
    completed: trials.length,
    cliMs: median(trials.map((t) => t.cli?.ms)),
    cliPeakMiB: median(trials.map((t) => t.cli?.peakTreeMiB)),
    ...(env.BENCH_VIEWPORTS === '1'
      ? {
          viewportsMs: median(trials.map((t) => t.viewports?.ms)),
          viewportsPeakMiB: median(trials.map((t) => t.viewports?.peakTreeMiB)),
        }
      : {}),
    coldMs: median(trials.map((t) => t.coldMs)),
    freshResizeMs: median(trials.map((t) => t.rows.find((row) => row.name === 'freshResize')?.p50)),
    reflowMs: median(trials.map((t) => t.rows.find((row) => row.name === 'reflow')?.p50)),
    firstMs: median(trials.map((t) => t.rows.find((row) => row.name === 'first').ms)),
    coldPeakMiB: median(trials.map((t) => t.coldPeakMiB)),
    pagesPerSecond: stat('perSec'),
    p50: stat('p50'),
    p95: stat('p95'),
    crawlPeakMiB: median(trials.map((t) => t.crawlPeakMiB)),
    peakTreeMiB: median(trials.map((t) => t.peakTreeMiB)),
    ...(trials.length && trials.every((t) => t.captures)
      ? {
          firstPngMs: median(trials.map((t) => t.rows.find((r) => r.name === 'firstPNG').p50)),
          repeatPngMs: median(trials.map((t) => t.rows.find((r) => r.name === 'repeatLargePNG').p50)),
          pngRssDeltaMiB: median(
            trials.map(({ captures: c }) => (c.after.rss - c.before.rss) / 1048576),
          ),
        }
      : {}),
    ...(trials.length && trials.every((t) => t.retained)
      ? Object.fromEntries(
          ['heapUsed', 'arrayBuffers', 'rss'].map((key) => [
            key + 'DeltaMiB',
            median(trials.map(({ retained: r }) => (r.after[key] - r.before[key]) / 1048576)),
          ]),
        )
      : {}),
  }
})
writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
console.log('Median by engine · times in ms · sampled process tree RSS in MiB')
console.table(
  report.summary.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(2) : v]),
    ),
  ),
)
console.log('JSON', output, '· JS / dynamic scripts unsupported in Vein')
