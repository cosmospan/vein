const snippets = {
  act: [
    'node cli.mjs run examples/directory.html \\\n  --job examples/job.json --out frame.png',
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
  b.onclick = async () => {
    const cmd = b.closest('.terminal').querySelector('.command')
    try {
      await navigator.clipboard.writeText(cmd.textContent)
      b.textContent = 'Copied'
    } catch {
      const range = document.createRange()
      range.selectNodeContents(cmd)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      b.textContent = 'Selected'
    }
    setTimeout(() => (b.textContent = 'Copy'), 1800)
  }
}

const install = document.querySelector('#install .command')
const guide = document.querySelector('#guide')
const guides = {
  shell: ['Shell', install.textContent, guide.textContent],
  node: [
    'Shell · Node ESM',
    `node --input-type=module <<'JS'
import { run } from './index.mjs'
const result = await run('examples/directory.html', {
  fields: { title: 'h1' }
})
console.log(result.backend, result.data.title)
JS`,
    'After installing, run this from the repository root. Expect the selected backend and “Package index”.',
  ],
  mcp: [
    'Shell · stdio',
    'node cli.mjs mcp examples/directory.html',
    'Configure an MCP client to launch this command with absolute paths. Call observe, then act with the Categories ref and the expectation in examples/job.json. Call capture for a PNG.',
  ],
  release: [
    'Shell · v0.1.0-alpha.2',
    `git clone --branch v0.1.0-alpha.2 --depth 1 https://github.com/cosmospan/vein.git vein-alpha
cd vein-alpha
npm ci --omit=dev --ignore-scripts
npm run build:core
node cli.mjs observe examples/directory.html`,
    'The published alpha has a separate installation. It requires Node 26, Blood 0.0.27 and LLVM with wasm-ld. The bundled Node runtime and doctor are in development.',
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
