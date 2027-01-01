// Exercise the actual production install from a directory without build outputs.
import { cpSync, mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
const cwd = mkdtempSync(join(tmpdir(), 'vein-production-'))
const env = { ...process.env, VEIN_BACKEND: 'auto', NODE_PATH: '' }
try {
  for (const name of [
    'cli.mjs',
    'index.mjs',
    'lib',
    'runtime',
    'examples',
    'package.json',
    'package-lock.json',
    'VERSION',
  ])
    cpSync(name, join(cwd, name), { recursive: true })
  // npm.cmd is a batch file on Windows. Use npm's own JS entry point
  // when invoked via npm run, with the same Node executable as the tests.
  const npm = process.env.npm_execpath
  const install = ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund']
  execFileSync(npm ? process.execPath : 'npm', npm ? [npm, ...install] : install, {
    cwd,
    env,
    stdio: 'inherit',
  })
  const node = (...args) => execFileSync(process.execPath, args, { cwd, env, encoding: 'utf8' })
  const cmd = (...args) => JSON.parse(node('cli.mjs', ...args))
  const health = cmd('doctor')
  assert.equal(health.backend, 'wasm')
  assert.ok(health.hitTest && health.resize && health.png)
  const noJobs =
    'data:text/javascript,' +
    encodeURIComponent(`
    import { registerHooks } from 'node:module'
    registerHooks({ resolve(name,context,next) {
      if (name==='zod') throw Error('Unexpected job validator')
      return next(name,context)
    }})
  `)
  const inspect = (...args) => JSON.parse(node('--import', noJobs, 'cli.mjs', ...args))
  const sweep = inspect('viewports', 'examples/directory.html', '--width', '390,900,1280')
  assert.equal(sweep.backend, 'wasm')
  assert.deepEqual(
    sweep.views.map((v) => v.viewport.width),
    [390, 900, 1280],
  )
  assert.equal(sweep.views[1].controls[0].box[0], 744)
  const pdf = inspect('pdf', 'examples/directory.html', '--full-page', '--out', 'directory.pdf')
  assert.equal(pdf.backend, 'wasm')
  assert.equal(readFileSync(join(cwd, 'directory.pdf')).subarray(0, 5).toString(), '%PDF-')
  const preview = inspect('render', 'examples/directory.html', '--width', '900', '--out', 'preview.png')
  assert.equal(preview.controls[0].box[0], 744)
  assert.equal(readFileSync(join(cwd, 'preview.png')).readUInt32BE(16), 900)
  // Static reads must work even when a native canvas module cannot be loaded.
  const blockRenderer = `
    import { registerHooks } from 'node:module'
    registerHooks({ resolve(name,context,next) {
      if (name==='zod'||name==='@napi-rs/canvas'||name==='css-tree'||name.startsWith('css-tree/')||name==='koffi') throw Error('Unexpected '+name)
      return next(name,context)
    }})
  `
  const staticOnly = node(
    '--import',
    'data:text/javascript,' + encodeURIComponent(blockRenderer),
    'cli.mjs',
    'extract',
    'examples/directory.html',
    '--job',
    'examples/fields.json',
  )
  assert.equal(JSON.parse(staticOnly).data.heading, 'Package index')
  node(
    '--import',
    'data:text/javascript,' + encodeURIComponent(blockRenderer),
    '--input-type=module',
    '-e',
    `
      import { scrape,readDocument } from './index.mjs'
      const doc=await readDocument('examples/directory.html',['text','markdown','links'])
      if(!doc.data.markdown.includes('# Package index')||!doc.data.links.length) throw Error('Document API failed')
      const result = await scrape('examples/directory.html',{title:'h1'})
      if (result.data.title !== 'Package index') throw Error('Static API failed')
    `,
  )
  // The installed API can inspect a fixed control without loading font or raster code.
  const noCanvas = `
    import { registerHooks } from 'node:module'
    registerHooks({ resolve(name,context,next) {
      if (name==='@napi-rs/canvas') throw Error('Unexpected canvas')
      if (name==='zod') throw Error('Unexpected job validator')
      return next(name,context)
    }})
  `
  node(
    '--import',
    'data:text/javascript,' + encodeURIComponent(noCanvas),
    '--input-type=module',
    '-e',
    `
    import assert from 'node:assert/strict'
    import { Session } from './index.mjs'
    const s = new Session('<button popovertarget="x" style="width:100px;height:40px">Open</button>')
    const [control] = s.observe().controls
    assert.equal(control.actionable,true)
    assert.deepEqual(control.box, [8,8,100,40])
    assert.equal(s.resize(390,400).controls[0].actionable,true)
    assert.equal(s.frame.rasterized,false)
    assert.throws(() => s.frame.png(), /Unexpected canvas/)
  `,
  )
  const layout = '#width=390&stack=1&feature=1&menu='
  const replay = (...args) => node('examples/replay.mjs', ...args)
  const mobile = JSON.parse(replay(layout + 'open', '--out', 'mobile.png'))
  assert.equal(mobile.backend, 'wasm')
  assert.equal(mobile.action.status, 'verified')
  assert.deepEqual(mobile.action.observed, [110, 187, 264, 146])
  assert.equal(mobile.data.packages.length, 4)
  const png = readFileSync(join(cwd, 'mobile.png'))
  assert.equal(png.readUInt32BE(16), 390)
  assert.equal(png.readUInt32BE(20), 800)
  const reject = (args, code) => {
    const run = spawnSync(process.execPath, ['examples/replay.mjs', ...args], {
      cwd,
      env,
      encoding: 'utf8',
    })
    assert.equal(run.status, code, run.stderr)
    return run
  }
  const failed = reject(['https://vein.cosmospan.com/playground/' + layout + 'origin'], 2)
  const action = JSON.parse(failed.stdout).action
  assert.equal(action.status, 'placement_mismatch')
  assert.deepEqual(action.observed, [0, 0, 264, 146])
  assert.deepEqual(action.placement.expectedOrigin, [110, 187])
  assert.deepEqual(action.placement.delta, [-110, -187])
  assert.equal(action.placement.observedGap, -179)
  assert.match(reject([layout + 'origin', '--out', 'mobile.png'], 1).stderr, /EEXIST/)
  assert.deepEqual(readFileSync(join(cwd, 'mobile.png')), png)
  assert.match(reject(['https://invalid.example/' + layout + 'open'], 1).stderr, /Usage/)
  const page = 'examples/directory.html'
  const result = cmd('run', page, '--job', 'examples/job.json', '--out', 'frame.png')
  assert.equal(result.action.status, 'verified')
  assert.equal(result.backend, 'wasm')
  assert.equal(readFileSync(join(cwd, 'frame.png')).toString('ascii', 1, 4), 'PNG')
  assert.equal(cmd('crawl', page, '--job', 'examples/fields.json').records.length, 2)
  assert.equal(
    node(
      '--input-type=module',
      '-e',
      "import {run} from './index.mjs'; console.log((await run('examples/directory.html',{fields:{title:'h1'}})).data.title)",
    ).trim(),
    'Package index',
  )
  console.log('Production-only install passed WASM doctor, API, action, capture, replay and crawl')
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
