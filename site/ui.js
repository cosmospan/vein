import { navigation } from './navigation.js'
const snippets = {
  act: [
    'node cli.mjs run examples/directory.html \\\n  --job examples/job.json --out verification.png',
    {
      action: {
        dispatched: true,
        status: 'verified',
        trigger: [1004, 172, 156, 44],
        observed: [896, 224, 264, 146],
      },
    },
  ],
  viewports: [
    'node cli.mjs viewports examples/directory.html --width 900,1280',
    `{
  "views": [
    {
      "viewport": {"width": 900, "height": 800},
      "controls": [{"name": "Categories", "box": [744, 172, 156, 44]}]
    },
    {
      "viewport": {"width": 1280, "height": 800},
      "controls": [{"name": "Categories", "box": [1004, 172, 156, 44]}]
    }
  ]
}`,
  ],
  extract: [
    'node cli.mjs extract examples/directory.html \\\n  --job examples/fields.json',
    {
      data: { heading: 'Package index', names: ['Viewport', 'Waypoint', 'Ledger', 'Palette'] },
      complete: true,
    },
  ],
  crawl: [
    'node cli.mjs crawl examples/directory.html --job examples/fields.json --checkpoint sample.checkpoint.json --batch 1\nnode cli.mjs crawl examples/directory.html --job examples/fields.json --checkpoint sample.checkpoint.json --resume',
    { finished: true, complete: true, skipped: { duplicate: 1, scope: 0, depth: 0, limit: 0 } },
  ],
}
const list = document.querySelectorAll('[data-example]')
for (const b of list)
  b.onclick = () => {
    for (const other of list) other.setAttribute('aria-pressed', String(b === other))
    const [cmd, data] = snippets[b.dataset.example]
    document.querySelector('#example .command').textContent = cmd
    document.querySelector('#output').textContent =
      typeof data === 'string'
        ? data
        : JSON.stringify(data, null, 2).replace(
            /\[([^\]]+)\]/g,
            (_, s) => '[' + s.trim().replace(/,\s+/g, ', ') + ']',
          )
  }
list[0].click()
const install = document.querySelector('#install .command')
const guide = document.querySelector('#guide')
const guides = {
  shell: ['Shell', install.textContent, guide.textContent],
  native: [
    'Shell · Blood 0.0.27',
    'blood --version\nnpm run build:core\nVEIN_BACKEND=native node cli.mjs doctor',
    'Native builds require Blood 0.0.27, Clang 16+ and wasm-ld on PATH. Run build:core after installing dependencies. The diagnostic command should report native.',
  ],
  node: [
    'Shell · Node ESM',
    `node --input-type=module <<'JS'
import { run } from './index.mjs'
const result = await run('examples/directory.html', {
  fields: { title: 'h1' }
})
console.log(result.backend, result.data.title)
JS`,
    'Run the example from the repository root. It prints the active backend and the first heading, “Package index”.',
  ],
  mcp: [
    'Shell · stdio',
    'node cli.mjs mcp examples/directory.html',
    'Configure your MCP client to start the server over stdio using absolute paths. Call observe to get the Categories reference, then pass it to act with the expectation from examples/job.json.',
  ],
  release: [
    'Shell · v0.1.0-alpha.2',
    `git clone --branch v0.1.0-alpha.2 --depth 1 https://github.com/cosmospan/vein.git vein-alpha
cd vein-alpha
npm ci --omit=dev --ignore-scripts
npm run build:core
node cli.mjs observe examples/directory.html`,
    'The published alpha requires Node.js 26, Blood 0.0.27 and LLVM with wasm-ld. The bundled WebAssembly backend for Node.js and the doctor command are available in the development build.',
  ],
}
const choices = document.querySelectorAll('[data-guide]')
for (const button of choices)
  button.onclick = () => {
    const [kind, command, hint] = guides[button.dataset.guide]
    for (const option of choices) option.setAttribute('aria-pressed', String(button === option))
    document.querySelector('#example-kind').textContent = kind
    install.textContent = command
    guide.textContent = hint
  }

for (const link of document.querySelectorAll('[data-jump]')) {
  link.onclick = () => document.querySelector('[data-example="' + link.dataset.jump + '"]').click()
}
function near(selector, margin, fn) {
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect()
        fn(entry.target)
      }
    },
    { rootMargin: margin },
  )
  observer.observe(document.querySelector(selector))
}
function loadInspector() {
  if (document.querySelector('script[src="/inspect.js"]')) return
  const script = document.createElement('script')
  script.src = '/inspect.js'
  script.onerror = () => {
    document.querySelector('#state').textContent = 'Engine unavailable'
    document.querySelector('#extract-status').textContent = 'Could not load the engine. Reload to retry.'
  }
  document.head.append(script)
}
near('#engine', '100px', loadInspector)
const fixtures = document.querySelectorAll('[data-fixture]')
for (const button of fixtures) {
  button.onclick = () => {
    for (const option of fixtures) {
      option.setAttribute('aria-pressed', String(option === button))
      document.getElementById(option.getAttribute('aria-controls')).hidden = option !== button
    }
    document.querySelector('.charts.pending')?.classList.remove('pending')
  }
}
document.querySelector('.charts').classList.add('pending')
near('.charts', '0px', (el) => el.classList.remove('pending'))
const byId = (id) => document.getElementById(id)

function demo(verify) {
  byId('workbench').hidden = verify
  byId('verification').hidden = !verify
  byId('extract-tab').setAttribute('aria-pressed', String(!verify))
  byId('verify-tab').setAttribute('aria-pressed', String(verify))
  loadInspector()
}
byId('verify-tab').onclick = () => demo(true)
byId('extract-tab').onclick = () => demo(false)
byId('try').onclick = () => demo(false)
document.querySelector('[data-live]').onclick = () => demo(true)
const jumpGuide = (name) => document.querySelector('[data-guide="' + name + '"]').click()
for (const a of document.querySelectorAll('[data-path]')) a.onclick = () => jumpGuide(a.dataset.path)
document
  .querySelectorAll('a[href="#docs"]:not([data-path])')
  .forEach((a) => (a.onclick = () => jumpGuide('shell')))

const topics = [
  ['Run a CSS selector', 'engine', () => demo(false)],
  ['Install Vein · CLI quickstart', 'docs', () => jumpGuide('shell')],
  ['Build native · Blood and LLVM', 'docs', () => jumpGuide('native')],
  ['Run the Node API', 'docs', () => jumpGuide('node')],
  ['Configure an MCP client', 'docs', () => jumpGuide('mcp')],
  ['Published alpha · install', 'docs', () => jumpGuide('release')],
  ['Verify a click · live demo', 'engine', () => demo(true)],
  ['Blood core and source code', 'blood'],
  [
    'Extract structured JSON',
    'commands',
    () => document.querySelector('[data-example="extract"]').click(),
  ],
  ['Resume a crawl', 'commands', () => document.querySelector('[data-example="crawl"]').click()],
  ['Benchmarks and data', 'tests'],
  [
    'Troubleshooting · runtime diagnostics and doctor',
    'troubleshoot',
    () => {
      byId('troubleshoot').open = true
    },
  ],
  ['Open the playground', '/playground/'],
  ['Documentation · Developer guide', '/docs/'],
  ['CSS coverage and layout limits', '/docs/#css-coverage'],
  ['Crawl checkpoints and scope', '/docs/#crawl-and-resume'],
  ['Field extraction and evidence', '/docs/#field-extraction'],
  ['MCP configuration and tools', '/docs/#mcp'],
  ['Node API reference', '/docs/#node-api'],
]
navigation(topics)
