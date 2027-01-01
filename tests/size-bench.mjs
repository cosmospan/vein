// Count the compressed package artifacts actually needed on this platform.
// Only cached tarballs with matching lockfile integrity are counted.
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    timeout: 180000,
    env: { ...process.env, VEIN_BACKEND: 'auto', NODE_PATH: '' },
  }).trim()
const npm = (cwd, ...args) => run(process.execPath, [process.env.npm_execpath, ...args], cwd)
const cache = join(npm('.', 'config', 'get', 'cache'), '_cacache', 'content-v2', 'sha512')
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const packed = json('build/npm/manifest.json')
const archive = resolve('build/npm', packed.filename)
function measure(name, spec, cli, check) {
  const dir = mkdtempSync(join(tmpdir(), 'vein-size-'))
  try {
    writeFileSync(join(dir, 'package.json'), '{"private":true}')
    npm(
      dir,
      'install',
      '--omit=dev',
      '--include=optional',
      '--ignore-scripts',
      '--prefer-offline',
      '--no-audit',
      '--no-fund',
      spec,
    )
    const lock = json(join(dir, 'package-lock.json')).packages
    const modules = join(dir, 'node_modules')
    const seen = new Set(),
      packages = []
    let installedBytes = 0,
      compressedBytes = 0
    for (const item of readdirSync(modules, { recursive: true, withFileTypes: true })) {
      if (!item.isFile() || (item.parentPath === modules && item.name === '.package-lock.json')) continue
      installedBytes += statSync(join(item.parentPath, item.name)).size
    }
    for (const [path, entry] of Object.entries(lock)) {
      if (!path || !existsSync(join(dir, path, 'package.json'))) continue
      const { integrity, version } = entry
      assert.match(integrity, /^sha512-/)
      if (seen.has(integrity)) continue
      seen.add(integrity)
      const hex = Buffer.from(integrity.slice(7), 'base64').toString('hex')
      const file =
        path === 'node_modules/vein-engine'
          ? archive
          : join(cache, hex.slice(0, 2), hex.slice(2, 4), hex.slice(4))
      const data = readFileSync(file)
      assert.equal(hash('sha512', data, 'hex'), hex, path)
      compressedBytes += data.length
      packages.push({
        name: json(join(dir, path, 'package.json')).name,
        version,
        integrity,
        bytes: data.length,
      })
    }
    const version = run(process.execPath, [join(modules, cli), '--version'], dir)
    assert(version.includes(check))
    if (name === 'vein')
      assert.equal(
        JSON.parse(run(process.execPath, [join(modules, cli), 'doctor'], dir)).backend,
        'wasm',
      )
    return { name, version, installedBytes, compressedBytes, packages }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const report = {
  revision: run('git', ['rev-parse', 'HEAD'], '.'),
  platform: process.platform,
  arch: process.arch,
  node: process.version,
  npm: npm('.', '--version'),
  clients: [measure('vein', archive, 'vein-engine/cli.mjs', json('package.json').version)],
}
if (process.env.BENCH_BLOOD === '1')
  report.clients.push(
    measure(
      'blood-browser',
      '@context-dot-dev/blood-browser@0.1.14',
      '@context-dot-dev/blood-browser/launcher.cjs',
      '0.1.14',
    ),
  )
console.table(
  report.clients.map(({ name, packages, installedBytes, compressedBytes }) => ({
    name,
    packages: packages.length,
    installedMiB: installedBytes / 1048576,
    compressedMiB: compressedBytes / 1048576,
  })),
)
writeFileSync('build/size-bench.json', JSON.stringify(report, null, 2) + '\n')
