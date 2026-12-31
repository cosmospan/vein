import { extract } from '../lib/fields.mjs'
import { render } from '../lib/render.mjs'
import { boot, checkPlacement } from './wasm.mjs'

const $ = (id) => document.getElementById(id)
async function start() {
  await boot(Uint8Array.from(atob(BINARY), (c) => c.charCodeAt(0)))
  setupExample()
  const doc = new DOMParser().parseFromString(FIXTURE, 'text/html')
  const style = doc.querySelector('style')
  const original = style.textContent.replace(/#(95213f|ad2445|a7284a)/g, '#bd0e2a')
  const button = doc.querySelector('button'),
    panel = doc.querySelector('#menu')
  const gap = $('gap')
  let open = false
  function draw() {
    style.textContent = original.replace('anchor(bottom) + 8px', 'anchor(bottom) + ' + gap.value + 'px')
    const frame = render(doc, 1280, 800, new Set(open ? ['menu'] : []))
    const box = frame.elements.get(button).box,
      menu = frame.elements.get(panel)?.box
    const origin = (b) => b.slice(0, 2).join(', ')
    $('preview').replaceChildren(frame.canvas)
    $('origin').textContent = origin(box)
    $('position').textContent = menu ? origin(menu) : 'Closed'
    const check = menu && checkPlacement(box, menu, { gap: 8, tolerance: 0 })
    $('distance').textContent = check?.placement ? check.placement.observedGap + ' px' : '—'
    $('deviation').textContent = check?.placement ? check.placement.delta.join(', ') + ' px' : '—'
    $('offset').value = gap.value + ' px'
    const status = !menu ? 'Ready' : check.verified ? 'Verified' : 'Rejected'
    $('state').dataset.status = $('state').textContent = status
    $('open-menu').textContent = open ? 'Close Categories' : 'Open Categories'
    $('open-menu').setAttribute('aria-expanded', String(open))
    $('open-menu').disabled = !frame.front(button)
    gap.disabled = !open
    $('reset').disabled = !open && gap.value === '8'
    function hit(e) {
      const r = frame.canvas.getBoundingClientRect()
      const x = ((e.clientX - r.left) * 1280) / r.width - box[0]
      const y = ((e.clientY - r.top) * 800) / r.height - box[1]
      return x >= 0 && y >= 0 && x < box[2] && y < box[3] && frame.front(button)
    }
    frame.canvas.onpointermove = (e) => {
      frame.canvas.style.cursor = hit(e) ? 'pointer' : 'default'
    }
    frame.canvas.onclick = (e) => {
      if (hit(e)) toggle()
    }
  }
  function toggle() {
    open = !open
    draw()
  }
  $('open-menu').onclick = toggle
  gap.oninput = draw
  $('reset').onclick = () => {
    gap.value = '8'
    open = false
    draw()
    $('open-menu').focus()
  }
  draw()
}
start().catch((error) => {
  $('state').textContent = 'Engine unavailable'
  $('extract-status').textContent = 'Engine unavailable. Reload to retry.'
  console.error(error)
})

// The Node example and the in-page run share the same field schema.
// Keep a separate unmodified fixture so layout controls can't affect extraction.
function setupExample() {
  const source = new DOMParser().parseFromString(FIXTURE, 'text/html')
  const selector = $('selector')
  const output = $('workbench').querySelector('pre')
  const views = document.querySelectorAll('[data-view]')
  const form = $('extract-form')
  const presets = form.querySelectorAll('[data-selector]')
  const code = {}
  const hints = {
    html: 'Input · examples/directory.html',
    code: 'Run in Bash from the repository root after installation.',
  }
  let valid = false,
    lastSelector
  function show(view) {
    for (const b of views) b.setAttribute('aria-pressed', String(b.dataset.view === view))
    const status = $('extract-status')
    output.replaceChildren()
    if (view === 'result' && code.result.startsWith('{')) {
      // Highlight JSON strings without interpreting any extracted text as HTML.
      const json = code.result
      let start = 0
      for (const token of json.matchAll(/"(?:[^"\\]|\\.)*"/g)) {
        const span = document.createElement('span')
        span.textContent = token[0]
        output.append(json.slice(start, token.index), span)
        start = token.index + token[0].length
        span.className = json[start] === ':' ? 'prop' : 'str'
      }
      output.append(json.slice(start))
    } else output.textContent = code[view]
    output.scrollTop = 0
    output.scrollLeft = 0
    status.textContent = hints[view]
    if (view === 'result') status.dataset.ok = String(valid)
    else delete status.dataset.ok
  }
  selector.oninput = () => {
    const query = selector.value.trim()
    selector.removeAttribute('aria-invalid')
    for (const preset of presets)
      preset.setAttribute('aria-pressed', String(preset.dataset.selector === query))
    if (query === lastSelector) {
      show('result')
      return
    }
    const status = $('extract-status')
    delete status.dataset.ok
    status.textContent = 'Press Enter or Run to update the result.'
  }
  function run() {
    valid = false
    const query = selector.value.trim()
    lastSelector = query
    const fields = { items: { selector: query, all: true } }
    for (const preset of presets)
      preset.setAttribute('aria-pressed', String(preset.dataset.selector === query))
    code.html = FIXTURE
    code.code = [
      "node --input-type=module <<'JS'",
      "import { scrape } from './index.mjs'",
      'const { data, errors } = await scrape(',
      "  'examples/directory.html',",
      '  ' + JSON.stringify(fields),
      ')',
      'console.log(JSON.stringify({ data, errors }, null, 2))',
      'JS',
    ].join('\n')
    try {
      const { data, errors } = extract(source, fields, {})
      code.result = JSON.stringify({ data, errors }, null, 2)
      const n = data.items?.length
      valid = !!n
      hints.result = n
        ? n + (n === 1 ? ' match' : ' matches') + ' · Validated by Blood'
        : 'No complete result · ' + errors.items
      selector.removeAttribute('aria-invalid')
    } catch (error) {
      if (error.name !== 'SyntaxError' && error.message !== 'invalid selector') throw error
      code.result = 'Invalid CSS selector. Try article h2 or .version.'
      hints.result = 'Check the selector and run again.'
      selector.setAttribute('aria-invalid', 'true')
    }
    show('result')
  }
  for (const b of views)
    b.onclick = () => {
      if (selector.value.trim() !== lastSelector && b.dataset.view !== 'html') {
        if (!form.reportValidity()) return
        run()
      }
      show(b.dataset.view)
    }
  for (const b of presets)
    b.onclick = () => {
      selector.value = b.dataset.selector
      run()
    }
  form.onsubmit = (e) => {
    e.preventDefault()
    run()
  }
  form.querySelector('[type=submit]').disabled = false
  run()
}
