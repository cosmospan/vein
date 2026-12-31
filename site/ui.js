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
    document.querySelector('#output').textContent = JSON.stringify(data, null, 2).replace(
      /\[([^\]]+)\]/g,
      (_, s) => '[' + s.trim().replace(/,\s+/g, ', ') + ']',
    )
  }
list[0].click()
for (const b of document.querySelectorAll('.copy')) {
  const target = b.closest('.terminal').querySelector('.command')
  new MutationObserver(() => {
    clearTimeout(b.timer)
    b.textContent = 'Copy'
    delete b.dataset.done
  }).observe(target, { childList: true })
  b.onclick = async () => {
    const cmd = target
    const value = cmd.textContent
    try {
      await navigator.clipboard.writeText(value)
      if (cmd.textContent !== value) return
      b.textContent = 'Copied'
    } catch {
      if (cmd.textContent !== value) return
      const range = document.createRange()
      range.selectNodeContents(cmd)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      b.textContent = 'Selected'
    }
    b.dataset.done = 'true'
    clearTimeout(b.timer)
    b.timer = setTimeout(() => {
      b.textContent = 'Copy'
      delete b.dataset.done
    }, 1800)
  }
}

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

const toggle = document.querySelector('#nav-toggle')
const nav = document.querySelector('#nav')
function menu(open) {
  nav.classList.toggle('open', open)
  toggle.setAttribute('aria-expanded', String(open))
}
toggle.onclick = () => menu(!nav.classList.contains('open'))
document.addEventListener('click', (e) => {
  if (!toggle.contains(e.target)) menu(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && nav.classList.contains('open')) {
    menu(false)
    toggle.focus()
  }
})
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
document.querySelector('.charts').classList.add('pending')
near('.charts', '0px', (el) => el.classList.remove('pending'))
const byId = (id) => document.getElementById(id)
const bench = byId('workbench')
const launch = byId('try')
function example(open) {
  bench.hidden = !open
  document.querySelector('.art').hidden = open
  launch.setAttribute('aria-expanded', String(open))
  launch.querySelector('span').textContent = open ? 'Show layers' : 'Run example'
  if (open) {
    loadInspector()
    if (matchMedia('(pointer: fine)').matches) byId('selector').focus({ preventScroll: true })
    else byId('close-bench').focus({ preventScroll: true })
    bench.scrollIntoView({ block: 'nearest' })
  } else launch.focus()
}
launch.onclick = () => example(bench.hidden)
byId('close-bench').onclick = () => example(false)
bench.onkeydown = (e) => {
  if (e.key === 'Escape') example(false)
}
const jumpGuide = (name) => document.querySelector('[data-guide="' + name + '"]').click()
for (const a of document.querySelectorAll('[data-path]')) a.onclick = () => jumpGuide(a.dataset.path)
document
  .querySelectorAll('a[href="#docs"]:not([data-path])')
  .forEach((a) => (a.onclick = () => jumpGuide('shell')))

const palette = byId('palette'),
  query = byId('query'),
  matches = byId('matches')
const topics = [
  ['Run a CSS selector', 'workbench', () => example(true)],
  ['Install Vein · CLI quickstart', 'docs', () => jumpGuide('shell')],
  ['Build native · Blood and LLVM', 'docs', () => jumpGuide('native')],
  ['Run the Node API', 'docs', () => jumpGuide('node')],
  ['Configure an MCP client', 'docs', () => jumpGuide('mcp')],
  ['Published alpha · install', 'docs', () => jumpGuide('release')],
  ['Verify a click · live demo', 'engine'],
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
  ['Documentation · GitHub', 'https://github.com/cosmospan/vein#readme'],
]
function find() {
  matches.replaceChildren()
  for (const [label, section, action] of topics) {
    if (
      !query.value
        .toLowerCase()
        .trim()
        .split(/\s+/)
        .every((word) => label.toLowerCase().includes(word))
    )
      continue
    const item = document.createElement('a')
    item.href = section.startsWith('/') || section.startsWith('https:') ? section : '#' + section
    item.textContent = label
    item.onclick = () => {
      palette.close()
      action?.()
    }
    matches.append(item)
  }
  if (!matches.childElementCount) matches.textContent = 'No matches. Try “install” or “API”.'
  matches.scrollTop = 0
}
function search() {
  menu(false)
  query.value = ''
  find()
  palette.showModal()
  query.focus()
}
query.oninput = find
byId('search').onclick = search
if (/Mac|iPhone|iPad/.test(navigator.platform)) byId('search').querySelector('kbd').textContent = '⌘ K'
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    if (palette.open) palette.close()
    else search()
  }
})
palette.onkeydown = (e) => {
  if (e.key === 'Enter' && e.target === query) {
    e.preventDefault()
    matches.firstElementChild?.click()
  }
  if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault()
    const options = [query, ...matches.children]
    const next = options.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)
    options[(next + options.length) % options.length].focus()
  }
}
palette.onclick = (e) => {
  if (e.target === palette) palette.close()
}
