// Exercise the exact archive in an unrelated project. No source-tree fallback.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, cpSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
const cwd = mkdtempSync(join(tmpdir(), 'vein consumer '))
const path = (name) => join(cwd, name)
const env = { ...process.env, VEIN_BACKEND: 'auto', NODE_PATH: '' }
const node = (...args) =>
  execFileSync(process.execPath, args, { cwd, env, encoding: 'utf8', timeout: 180000 })
const npm = (...args) => node(process.env.npm_execpath, ...args)
const { name, version } = JSON.parse(readFileSync('package.json'))
const archive = resolve('build/npm/' + name + '-' + version + '.tgz')
const manifest = JSON.parse(readFileSync('build/npm/manifest.json'))
assert.equal(
  manifest.integrity,
  'sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64'),
)
try {
  writeFileSync(path('package.json'), '{"private":true,"type":"module"}')
  npm('install', '--omit=dev', '--no-fund', '--no-audit', '--ignore-scripts', archive)
  const installed = path('node_modules/' + name)
  const meta = JSON.parse(readFileSync(join(installed, 'package.json')))
  assert.equal(meta.version, version)
  assert.equal(meta.license, JSON.parse(readFileSync('package.json')).license)
  assert.equal(meta.license, 'Apache-2.0')
  const normalized = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
  for (const file of ['LICENSE', 'NOTICE']) {
    assert.equal(normalized(join(installed, file)), normalized(file))
  }
  assert.match(
    readFileSync(join(installed, 'THIRD_PARTY_NOTICES.txt'), 'utf8'),
    /LinkeDOM.*\n[\s\S]*ISC License/,
  )
  assert.match(
    readFileSync(join(installed, 'THIRD_PARTY_NOTICES.txt'), 'utf8'),
    /Blood 0\.0\.27[\s\S]*MIT License/,
  )
  if (existsSync('RELEASE_HOLD.md'))
    assert.equal(meta.private, true, 'release hold requires a private package')
  assert.equal(meta.scripts, undefined)
  assert.equal(meta.publishConfig.tag, 'beta')
  assert.equal(meta.dependencies.koffi, undefined)
  if (process.env.VEIN_REQUIRE_PUBLIC === '1') {
    assert(!meta.private)
  }
  assert.deepEqual(readFileSync(join(installed, 'runtime/vein.wasm')), readFileSync('runtime/vein.wasm'))
  const bin = path('node_modules/.bin/vein' + (process.platform === 'win32' ? '.cmd' : ''))
  assert(existsSync(bin))
  const cli = (...args) => npm('exec', '--offline', '--', 'vein', ...args).trim()
  assert.equal(cli('--version'), 'vein ' + version)
  const health = JSON.parse(cli('doctor'))
  assert(health.ok && health.backend === 'wasm' && health.png && health.hitTest)
  const html = path('sample.html')
  writeFileSync(html, '<h1>Catalog</h1><a href=/items>Items</a>')
  assert.equal(JSON.parse(cli('markdown', 'sample.html')).data.markdown, '# Catalog\n\n[Items](/items)')
  const example = readFileSync(join(installed, 'README.md'), 'utf8').split('~~~js\n')[1].split('~~~')[0]
  writeFileSync(path('inspect.mjs'), example)
  assert.match(node('inspect.mjs'), /Catalog/)
  const batch = readFileSync(join(installed, 'README.md'), 'utf8').split('~~~js\n')[2].split('~~~')[0]
  writeFileSync(path('batch.mjs'), batch)
  assert.match(node('batch.mjs'), /# Catalog/)
  assert.equal(readFileSync(path('mobile.png')).readUInt32BE(16), 390)
  cli('pdf', 'sample.html', '--out', 'sample.pdf')
  assert.equal(readFileSync(path('sample.pdf')).subarray(0, 5).toString(), '%PDF-')
  cpSync('examples', path('examples'), { recursive: true })
  const action = JSON.parse(cli('run', 'examples/directory.html', '--job', 'examples/job.json'))
  assert.equal(action.action.status, 'verified')
  assert.equal(action.data.packages.length, 4)
  const client = new Client({ name: 'vein-consumer', version: '1.0.0' })
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [join(installed, 'cli.mjs'), 'mcp', html],
        cwd,
        env,
      }),
    )
    const response = await client.callTool({ name: 'read', arguments: { formats: ['text'] } })
    assert.match(JSON.parse(response.content[0].text).data.text, /Catalog/)
  } finally {
    await client.close()
  }
  cpSync('tests/types', path('types'), { recursive: true })
  node(
    resolve('node_modules/typescript/bin/tsc'),
    '-p',
    'types',
    '--typeRoots',
    resolve('node_modules/@types'),
  )
  if (process.env.VEIN_AUDIT === '1') console.log(npm('audit', '--omit=dev', '--audit-level=high'))
  console.log(
    name,
    version,
    process.platform,
    'passed installed CLI, WASM, types, MCP, capture and action checks',
  )
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
