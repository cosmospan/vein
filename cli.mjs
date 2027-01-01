#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFile, writeFile } from 'node:fs/promises'
import { configureCLI } from './lib/canvas.mjs'
import { formats } from './lib/formats.mjs'
import { version } from './lib/version.mjs'
import { parseViewport } from './lib/viewport.mjs'

const help = `Vein v${version} · Blood layout and static HTML tools
Usage   vein COMMAND [SOURCE] [options]
SOURCE  Local HTML path or HTTP(S) URL. Page scripts stay inert.

  doctor                         Check layout, resizing, hit testing and PNG output
  observe SOURCE                 Inspect controls, geometry and warnings
  viewports SOURCE --width LIST  Inspect one page at up to 16 comma-separated widths
  text | markdown | html SOURCE  Read a document, optionally save with --out FILE
  links | metadata | tables SOURCE  Read structured data as JSON
  render SOURCE --out FILE       Write a PNG to a new path
  screenshot | pdf SOURCE --out FILE [--full-page]  Save a PNG or raster PDF
  extract SOURCE --job FILE      Read fields from source DOM
  run SOURCE --job FILE          Observe, act, verify and extract
  crawl SOURCE --job FILE        Follow matching links in scope
  batch MANIFEST.json            Serve fresh screenshots and Markdown by source ID
  serve SOURCE                   Start a token-protected HTTP session on loopback
  mcp SOURCE                     Serve one page on stdio

Scene options  --width N --height N (1–4096, default 1280 × 800)
Capture        --out FILE with render, observe, run or extract
Crawl          --pages N --depth N --batch N --link SELECTOR
               --checkpoint FILE [--resume]
Runtime        VEIN_BACKEND=auto|native|wasm (auto prefers a local build)
               VEIN_TEXT_RENDERER=system|portable (CLI default system)
Exit           0 success or paused, 1 error, 2 incomplete or unverified

vein doctor
vein viewports page.html --width 390,800,1280
vein markdown page.html
vein screenshot page.html --width 390 --out mobile.png

Guide  https://vein.cosmospan.com/docs/`

async function doctor() {
  const { doctor } = await import('./lib/doctor.mjs')
  console.log(JSON.stringify(doctor()))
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
      'full-page': { type: 'boolean' },
      resume: { type: 'boolean' },
      help: { type: 'boolean' },
      version: { type: 'boolean' },
    },
  })
  if (v.version) return console.log('vein ' + version)
  if (v.help || !cmd || cmd === 'help') return console.log(help)
  configureCLI()
  if (v['full-page'] && !['screenshot', 'pdf'].includes(cmd))
    throw Error(cmd + ' does not accept --full-page')
  if (formats.includes(cmd)) {
    if (!source || extra.length || Object.keys(v).some((k) => k !== 'out') || v.out === '')
      throw Error(cmd + ' requires SOURCE and optional --out FILE')
    const { readDocument } = await import('./lib/document.mjs')
    const { data, ...info } = await readDocument(source, [cmd])
    if (v.out) {
      const value = data[cmd]
      await writeFile(v.out, typeof value === 'string' ? value : JSON.stringify(value, null, 2), {
        flag: 'wx',
      })
      return console.log(JSON.stringify({ ...info, out: v.out }))
    }
    return console.log(JSON.stringify({ ...info, data }))
  }
  if (cmd === 'batch') {
    if (!source || extra.length || Object.keys(v).length) throw Error('batch requires one manifest path')
    const { serveBatch } = await import('./lib/server.mjs')
    const { url, token } = await serveBatch(JSON.parse(await readFile(source, 'utf8')))
    return console.log(JSON.stringify({ url, token }))
  }
  if (cmd !== 'crawl' && cmd !== 'viewports') {
    for (const key of Object.keys(v)) {
      if (
        ['checkpoint', 'batch', 'pages', 'depth', 'link', 'resume'].includes(key) ||
        cmd === 'doctor' ||
        (['mcp', 'serve'].includes(cmd) && !['width', 'height'].includes(key))
      )
        throw Error(cmd + ' does not accept --' + key)
    }
  }
  if (cmd === 'doctor' && !source) return doctor()
  if (
    !source ||
    extra.length ||
    ![
      'observe',
      'viewports',
      'render',
      'extract',
      'run',
      'crawl',
      'mcp',
      'serve',
      'screenshot',
      'pdf',
    ].includes(cmd)
  )
    throw Error(help)
  const size = (width) =>
    parseViewport({ width: Number(width ?? 1280), height: Number(v.height ?? 800) })
  if (cmd === 'viewports') {
    if (
      Object.keys(v).some((k) => k !== 'width' && k !== 'height') ||
      !/^\d+(?:,\d+){0,15}$/.test(v.width ?? '')
    )
      throw Error('viewports requires --width with 1 to 16 comma-separated widths and optional --height')
    // Check every size before the first read. Retain observations only.
    const sizes = v.width.split(',').map(size)
    const { openSession } = await import('./lib/run.mjs')
    const session = await openSession(source, sizes[0])
    const views = sizes.map(({ width, height }, i) =>
      i ? session.resize(width, height) : session.observe(),
    )
    console.log(JSON.stringify({ engine: 'vein', backend: views[0].backend, views }))
    return
  }
  const view = v.width !== undefined || v.height !== undefined ? size(v.width) : undefined
  if (cmd === 'serve') {
    const { serveHTTP } = await import('./lib/server.mjs')
    const { url, token } = await serveHTTP(source, view)
    return console.log(JSON.stringify({ url, token }))
  }
  if (cmd === 'mcp') return (await import('./lib/mcp.mjs')).serve(source, view)
  if (['screenshot', 'pdf'].includes(cmd)) {
    if (!v.out || v.job !== undefined) throw Error(cmd + ' requires --out and does not accept --job')
    const { openSession } = await import('./lib/run.mjs')
    const page = await openSession(source, view)
    const options = { format: cmd === 'pdf' ? 'pdf' : 'png', fullPage: !!v['full-page'] }
    await writeFile(v.out, page.capture(options), { flag: 'wx' })
    return console.log(JSON.stringify({ ...page.observe(), ...options, out: v.out }))
  }
  if (cmd === 'render' && !v.out) throw Error('render requires --out')
  const { run, openSession } = await import('./lib/run.mjs')
  if (!v.job && ['observe', 'render', 'run'].includes(cmd)) {
    const session = await openSession(source, view)
    const result = session.observe()
    if (v.out) await writeFile(v.out, session.frame.png(), { flag: 'wx' })
    console.log(JSON.stringify(result))
    return
  }
  // A fields-only job goes through the same strict field validator as the
  // Node extractor. Any other keys require the complete action schema.
  const raw = v.job ? JSON.parse(await readFile(v.job, 'utf8')) : undefined
  const staticJob =
    (cmd === 'extract' || cmd === 'crawl') &&
    !v.out &&
    !view &&
    raw &&
    Object.hasOwn(raw, 'fields') &&
    Object.keys(raw).length === 1
  const { config, fields } = staticJob ? {} : await import('./lib/schema.mjs')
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
        ? 'Install vein-engine with optional dependencies enabled. From source, run npm ci --ignore-scripts.'
        : undefined
  console.error(JSON.stringify({ error: e.message, hint }))
  process.exitCode = 1
})
