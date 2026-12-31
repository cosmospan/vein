// Exercise the actual production install from a directory without build outputs.
import { cpSync, mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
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
  execFileSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd,
    env,
    stdio: 'inherit',
  })
  const node = (...args) => execFileSync(process.execPath, args, { cwd, env, encoding: 'utf8' })
  const cmd = (...args) => JSON.parse(node('cli.mjs', ...args))
  assert.equal(cmd('doctor').backend, 'wasm')
  // Static reads must work even when a native canvas module cannot be loaded.
  const blockRenderer = `
    import { registerHooks } from 'node:module'
    registerHooks({ resolve(name,context,next) {
      if (name==='@napi-rs/canvas'||name==='css-tree'||name==='koffi') throw Error('Unexpected '+name)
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
  console.log('Production-only install passed WASM doctor, API, action, capture and crawl')
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
