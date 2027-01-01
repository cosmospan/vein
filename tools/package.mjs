// Only the staged, reviewed runtime is distributable. The source checkout stays private to npm.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  existsSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
const read = (file) => readFileSync(file, 'utf8')
const manifest = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const version = read('VERSION').trim()
assert.match(version, /^\d+\.\d+\.\d+-beta\.\d+$/)
assert.equal(manifest.name, 'vein-engine')
assert.equal(manifest.private, true)
for (const record of [manifest, lock, lock.packages['']]) assert.equal(record.version, version)
assert(read('src/package.blood').includes('version: "' + version + '"'))
assert(read('site/index.html').includes('v' + version))
assert(WebAssembly.validate(readFileSync('runtime/vein.wasm')))
const output = resolve('build/npm')
mkdirSync(output, { recursive: true })
const dir = mkdtempSync(join(output, 'stage-'))
const file = (name) => join(dir, name)
const expected = [
  'package.json',
  'README.md',
  'index.mjs',
  'index.d.ts',
  'VERSION',
  'cli.mjs',
  'runtime/vein.wasm',
  'THIRD_PARTY_NOTICES.txt',
]
try {
  for (const name of expected.slice(2, -1)) cpSync(name, file(name))
  for (const entry of readdirSync('lib', { withFileTypes: true })) {
    assert(entry.isFile() && entry.name.endsWith('.mjs'), 'unexpected lib entry ' + entry.name)
    expected.push('lib/' + entry.name)
    cpSync('lib/' + entry.name, file('lib/' + entry.name))
  }
  cpSync('docs/npm.md', file('README.md'))
  const { scripts, devDependencies, overrides, private: privateRoot, ...pkg } = manifest
  pkg.publishConfig = { access: 'public', tag: 'beta', registry: 'https://registry.npmjs.org/' }
  assert(read('LICENSE').trim(), 'The archive requires a nonempty rights notice')
  cpSync('LICENSE', file('LICENSE'))
  expected.push('LICENSE')
  if (!pkg.license || pkg.license === 'UNLICENSED') {
    pkg.private = true
    pkg.license = 'UNLICENSED'
    console.warn('Project license pending. Private package for local testing only.')
  }
  if (existsSync('RELEASE_HOLD.md')) {
    pkg.private = true
    console.warn('Release hold active. See RELEASE_HOLD.md. Local testing only.')
  }
  // Consumers do not inherit npm overrides. Ship LinkeDOM's own code with
  // its notice, keeping patched parser dependencies external and auditable.
  // The shim matches its worker target. Vein handles drawing independently.
  const result = await build({
    entryPoints: ['node_modules/linkedom/esm/index.js'],
    outfile: file('lib/dom.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    metafile: true,
    minify: true,
    alias: { canvas: resolve('node_modules/linkedom/commonjs/canvas-shim.cjs') },
  })
  for (const name of Object.keys(result.metafile.inputs))
    assert(name.startsWith('node_modules/linkedom/'), name)
  const libs = new Set(
    Object.values(result.metafile.outputs).flatMap((o) => o.imports.map((i) => i.path.split('/')[0])),
  )
  for (const name of ['htmlparser2', 'css-select', 'uhyphen', 'cssomnom']) assert(libs.has(name), name)
  delete pkg.dependencies.linkedom
  delete pkg.dependencies.koffi
  for (const name of libs) {
    assert(Object.hasOwn(lock.packages, 'node_modules/' + name), name)
    pkg.dependencies[name] = lock.packages['node_modules/' + name].version
  }
  assert.equal(pkg.dependencies.htmlparser2, overrides.linkedom.htmlparser2)
  pkg.files.push('THIRD_PARTY_NOTICES.txt')
  writeFileSync(
    file('THIRD_PARTY_NOTICES.txt'),
    'LinkeDOM ' +
      manifest.dependencies.linkedom +
      ' (lib/dom.mjs)\n\n' +
      read('node_modules/linkedom/LICENSE') +
      '\n\n' +
      read('runtime/BLOOD-LICENSE.txt'),
  )
  writeFileSync(file('package.json'), JSON.stringify(pkg, null, 2) + '\n')
  const [packed] = JSON.parse(
    execFileSync(
      process.execPath,
      [process.env.npm_execpath, 'pack', '--ignore-scripts', '--json', '--pack-destination', output],
      { cwd: dir, encoding: 'utf8' },
    ),
  )
  assert.deepEqual(packed.files.map((x) => x.path).sort(), expected.sort())
  assert(packed.size < 250000, 'unexpected package size')
  const { filename, entryCount, size, unpackedSize, integrity } = packed
  writeFileSync(join(output, 'manifest.json'), JSON.stringify(packed, null, 2) + '\n')
  console.log({ filename, entryCount, size, unpackedSize, integrity })
} finally {
  rmSync(dir, { recursive: true, force: true })
}
