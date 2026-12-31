import { render } from '../lib/render.mjs'
import { boot, verify } from './wasm.mjs'

const $ = (id) => document.getElementById(id)
async function start() {
  await boot(Uint8Array.from(atob(BINARY), (c) => c.charCodeAt(0)))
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
    $('distance').textContent = menu ? menu[1] - box[1] - box[3] + ' px' : '—'
    $('offset').value = gap.value + ' px'
    const status = !menu
      ? 'Ready'
      : verify(Int32Array.from(box), Int32Array.from(menu), 8, 1, 0) === 1
        ? 'Verified'
        : 'Rejected'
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
  console.error(error)
})
