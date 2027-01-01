import { build } from 'esbuild'
import { resolve } from 'node:path'
import fs from 'node:fs'
const read = (p) => fs.readFileSync(p, 'utf8')
fs.mkdirSync('build', { recursive: true })
const modulePath = process.argv.includes('--bundled') ? 'runtime/vein.wasm' : 'build/vein.wasm'
const bundle = (entry) =>
  build({
    entryPoints: [entry],
    bundle: true,
    platform: 'browser',
    minify: true,
    write: false,
    define: {
      FIXTURE: JSON.stringify(read('examples/directory.html')),
      BINARY: JSON.stringify(fs.readFileSync(modulePath).toString('base64')),
    },
    plugins: [
      {
        name: 'demo-host',
        setup(plugin) {
          plugin.onResolve({ filter: /^\.\/css\.mjs$/ }, () => ({ path: resolve('demo/css.mjs') }))
          plugin.onResolve({ filter: /^\.\/core\.mjs$/ }, () => ({ path: resolve('demo/wasm.mjs') }))
          plugin.onResolve({ filter: /^\.\/canvas\.mjs$/ }, () => ({
            path: resolve('demo/canvas.mjs'),
          }))
        },
      },
    ],
  })
const out = await bundle('demo/app.mjs')
const thirdParty = ['css-tree', 'mdn-data', 'source-map-js']
  .map((n) => n + '\n' + read('node_modules/' + n + '/LICENSE'))
  .join('\n\n')
const notices = [
  read('NOTICE'),
  read('LICENSE'),
  'Third-party notices',
  read('runtime/BLOOD-LICENSE.txt'),
  thirdParty,
].join('\n\n')
fs.writeFileSync(
  'build/demo.html',
  read('demo/page.html')
    .replace('<!-- mark -->', () => read('site/mark.svg'))
    .replace(
      '</main>',
      () =>
        '<details><summary>License and attribution</summary><pre>' +
        notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
        '</pre></details></main>',
    )
    .replace('__SCRIPT__', () => out.outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script')),
)
const inspect = await bundle('demo/inspect.mjs')
fs.writeFileSync('build/inspect.js', inspect.outputFiles[0].text + '\n/*\n' + notices + '\n*/\n')
