#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFile, writeFile } from 'node:fs/promises'
import { version } from './lib/version.mjs'

const help = `Vein v${version} · Blood layout and static HTML tools
Usage   node cli.mjs COMMAND [SOURCE] [options]
SOURCE  Local HTML path or HTTP(S) URL. Page scripts stay inert.

  doctor                         Check the runtime and render a tiny PNG
  observe SOURCE                 Inspect controls, geometry and warnings
  viewports SOURCE --width LIST  Inspect one page at up to 16 comma-separated widths
  render SOURCE --out FILE       Write a PNG to a new path
  extract SOURCE --job FILE      Read fields from source DOM
  run SOURCE --job FILE          Observe, act, verify and extract
  crawl SOURCE --job FILE        Follow matching links in scope
  mcp SOURCE                     Serve one page on stdio

Scene options  --width N --height N (1–4096, default 1280 × 800)
Capture        --out FILE with render, observe, run or extract
Crawl          --pages N --depth N --batch N --link SELECTOR
               --checkpoint FILE [--resume]
Runtime        VEIN_BACKEND=auto|native|wasm (auto prefers a local build)
Exit           0 success or paused, 1 error, 2 incomplete or unverified

node cli.mjs doctor
node cli.mjs viewports examples/directory.html --width 390,800,1280
node cli.mjs run examples/directory.html --job examples/job.json
node cli.mjs render examples/directory.html --width 390 --out mobile.png`

async function doctor() {
  const { backend, Session } = await import('./index.mjs')
  const s = new Session(
    '<style>body{margin:0}</style><div style="width:50%;height:8px;background:red"></div>',
    'doctor',
    32,
    16,
  )
  if (
    s.frame.elements.get(s.doc.querySelector('div')).box[2] !== 16 ||
    s.frame.png().toString('ascii', 1, 4) !== 'PNG'
  )
    throw Error('Layout or PNG check failed')
  console.log(
    JSON.stringify({
      ok: true,
      version,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      backend,
      layout: true,
      png: true,
      scripts: false,
    }),
  )
}
async function main() {
  const {
    values: v,
    positionals: [cmd, source, ...extra],
  } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(
        ['out', 'width', 'height', 'job', 'checkpoint', 'batch', 'pages', 'depth', 'link'].map((k) => [
          k,
          { type: 'string' },
        ]),
      ),
      resume: { type: 'boolean' },
      help: { type: 'boolean' },
      version: { type: 'boolean' },
    },
  })
  if (v.version) return console.log('vein ' + version)
  if (v.help || !cmd || cmd === 'help') return console.log(help)
  if (cmd !== 'crawl' && cmd !== 'viewports') {
    for (const key of Object.keys(v)) {
      if (
        ['checkpoint', 'batch', 'pages', 'depth', 'link', 'resume'].includes(key) ||
        cmd === 'doctor' ||
        (cmd === 'mcp' && !['width', 'height'].includes(key))
      )
        throw Error(cmd + ' does not accept --' + key)
    }
  }
  if (cmd === 'doctor' && !source) return doctor()
  if (
    !source ||
    extra.length ||
    !['observe', 'viewports', 'render', 'extract', 'run', 'crawl', 'mcp'].includes(cmd)
  )
    throw Error(help)
  const { run, openSession } = await import('./lib/run.mjs')
  // Jobs still go through the strict schema. An unconfigured observation
  // needs only the default session, with no job to validate.
  if (cmd === 'observe' && !v.job && !v.out && v.width === undefined && v.height === undefined) {
    console.log(JSON.stringify((await openSession(source)).observe()))
    return
  }
  // A fields-only job goes through the same strict field validator as the
  // Node extractor. Any other keys require the complete action schema.
  const raw =
    v.job && cmd !== 'viewports' && cmd !== 'mcp' ? JSON.parse(await readFile(v.job, 'utf8')) : undefined
  const staticJob =
    (cmd === 'extract' || cmd === 'crawl') &&
    !v.out &&
    v.width === undefined &&
    v.height === undefined &&
    raw &&
    Object.hasOwn(raw, 'fields') &&
    Object.keys(raw).length === 1
  const { config, fields, viewport } = staticJob ? {} : await import('./lib/schema.mjs')
  if (cmd === 'viewports') {
    if (
      Object.keys(v).some((k) => k !== 'width' && k !== 'height') ||
      !/^\d+(?:,\d+){0,15}$/.test(v.width ?? '')
    )
      throw Error('viewports requires --width with 1 to 16 comma-separated widths and optional --height')
    // Check every size before the first read. Retain observations only.
    const sizes = v.width
      .split(',')
      .map((w) => viewport.parse({ width: Number(w), height: Number(v.height ?? 800) }))
    const session = await openSession(source, sizes[0])
    const views = sizes.map(({ width, height }, i) =>
      i ? session.resize(width, height) : session.observe(),
    )
    console.log(JSON.stringify({ engine: 'vein', backend: views[0].backend, views }))
    return
  }
  const view =
    v.width !== undefined || v.height !== undefined
      ? viewport.parse({ width: Number(v.width ?? 1280), height: Number(v.height ?? 800) })
      : undefined
  if (cmd === 'mcp') return (await import('./lib/mcp.mjs')).serve(source, view)
  const job = staticJob ? raw : v.job ? config.parse(raw) : {}
  if (job.capture && !v.out) throw Error('capture requires --out')
  if (view) job.viewport = view
  if (!staticJob && ['extract', 'crawl'].includes(cmd)) fields.parse(job.fields)
  if (cmd === 'crawl') {
    const { crawl } = await import('./lib/crawl.mjs')
    if (job.viewport || job.click || job.expect || job.waitFor || v.out)
      throw Error('crawl accepts static fields only')
    const result = await crawl(source, job.fields, {
      checkpoint: v.checkpoint,
      resume: v.resume,
      pages: +(v.pages ?? 10),
      depth: +(v.depth ?? 3),
      batch: +(v.batch ?? 1000),
      link: v.link,
    })
    console.log(JSON.stringify(result))
    if (result.finished && !result.complete) process.exitCode = 2
    return
  }
  if (cmd === 'render' && !v.out) throw Error('render requires --out')
  if (cmd !== 'run' && (job.click || job.expect)) throw Error('only run accepts actions')
  if (cmd === 'extract' && !v.out && !job.waitFor && !job.viewport) {
    const { scrape } = await import('./lib/source.mjs')
    const result = await scrape(source, job.fields)
    console.log(JSON.stringify(result))
    if (!result.complete) process.exitCode = 2
    return
  }
  const { png, ...result } = await run(source, { ...job, capture: !!v.out })
  if (png) await writeFile(v.out, png, { flag: 'wx' })
  console.log(JSON.stringify(result))
  if (result.complete === false || (result.action && result.action.status !== 'verified'))
    process.exitCode = 2
}
main().catch((e) => {
  const hint =
    e.code === 'EEXIST'
      ? 'Choose a new output or checkpoint path.'
      : e.code === 'ERR_MODULE_NOT_FOUND'
        ? 'Run npm ci --omit=dev --ignore-scripts.'
        : undefined
  console.error(JSON.stringify({ error: e.message, hint }))
  process.exitCode = 1
})
