import { render } from '../lib/render.mjs'
import { boot, verify, clean, field } from './wasm.mjs'
const $ = (id) => document.getElementById(id)
const source = FIXTURE
async function start() {
  await boot(Uint8Array.from(atob(BINARY), (c) => c.charCodeAt(0)))
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const control = doc.querySelector('button'),
    target = doc.querySelector('#menu')
  let open = false,
    frame,
    number = 0
  const getBox = (el) => frame.elements.get(el)?.box
  function draw() {
    frame = render(doc, +$('width').value, 800, new Set(open ? ['menu'] : []))
    const box = getBox(control),
      menu = getBox(target)
    const origin = (box) => (box ? box.slice(0, 2).join(', ') : 'Closed')
    $('frame').replaceChildren(frame.canvas)
    $('button').textContent = origin(box)
    $('menu').textContent = origin(menu)
    $('number').textContent = String(++number)
    $('toggle').textContent = open ? 'Close Categories' : 'Open Categories'
    $('result').textContent = !menu
      ? 'Ready to open'
      : verify(new Int32Array(box), new Int32Array(menu), 8, 1, 1) === 1
        ? 'Verified · 8 px below'
        : 'Unexpected position'
    frame.canvas.onclick = (ev) => {
      const rect = frame.canvas.getBoundingClientRect()
      const x = ((ev.clientX - rect.left) * frame.canvas.width) / rect.width,
        y = ((ev.clientY - rect.top) * frame.canvas.height) / rect.height
      if (
        x >= box[0] &&
        y >= box[1] &&
        x < box[0] + box[2] &&
        y < box[1] + box[3] &&
        frame.front(control)
      )
        toggle()
    }
  }
  function toggle() {
    open = !open
    draw()
  }
  $('toggle').onclick = toggle
  $('width').onchange = draw
  $('regression').onclick = () => {
    const mismatch = verify(Int32Array.from(getBox(control)), new Int32Array([0, 0, 264, 146]), 8, 1, 1)
    $('result').textContent = mismatch === 0 ? 'Rejected · menu at (0, 0)' : 'Unexpected result'
  }
  $('source').textContent = source
  const extract = (selector) => {
    const values = [...doc.querySelectorAll(selector)].map((n) => clean(n.textContent))
    if (
      field(
        Int32Array.from(values, (v) => new TextEncoder().encode(v).length),
        1,
        4096,
      ) !== 0
    )
      throw Error('Missing field')
    return values
  }
  const versions = extract('.version')
  extract('article h2').forEach((name, i) => {
    const row = document.createElement('div'),
      v = document.createElement('span')
    v.textContent = versions[i]
    row.append(name, v)
    $('values').append(row)
  })
  draw()
}
start().catch((e) => {
  $('result').textContent = e.message
  console.error(e)
})
