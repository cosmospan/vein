import { render } from '../lib/render.mjs'
import { boot, verify, clean, field } from './wasm.mjs'
const $ = (id) => document.getElementById(id)
const original = FIXTURE.replace(
  '</style>',
  `
@media (max-width: 600px) {
  :root { --gutter: 16px }
  main { padding: 18px var(--gutter) }
  .brand { font-size: 18px }
  .label { width: 120px }
  .rule { margin: 8px 0 20px }
  h1 { font-size: 22px; line-height: 28px; width: 170px }
  button { flex: none; width: 140px }
  .grid { grid-template-columns: 1fr; gap: var(--gutter) }
  article { padding: 16px }
}
</style>`,
)
async function start() {
  await boot(Uint8Array.from(atob(BINARY), (c) => c.charCodeAt(0)))
  const doc = new DOMParser().parseFromString(original, 'text/html')
  const style = doc.querySelector('style')
  const initial = style.textContent
  const stacked = `
.bar { flex-direction: column; align-items: flex-end; gap: 12px }
.bar h1 { align-self: flex-start; max-width: 100% }
`
  const featured = `
article { grid-column: 1 / -1; background: #fce5eb }
article + article { grid-column: auto; background: white }
@media (min-width: 601px) {
  .grid { grid-template-columns: repeat(3, 1fr); grid-auto-rows: auto }
  article { padding: 18px }
  article p { height: auto }
}
`
  const cards = [...doc.querySelectorAll('article')]
  const control = doc.querySelector('button'),
    target = doc.querySelector('#menu')
  let open = false,
    frame,
    number = 0
  if (matchMedia('(max-width: 620px)').matches) $('width').value = '390'
  const getBox = (el) => frame.elements.get(el)?.box
  function draw() {
    frame = render(doc, +$('width').value, 800, new Set(open ? ['menu'] : []))
    const box = getBox(control),
      menu = getBox(target)
    const origin = (box) => (box ? box.slice(0, 2).join(', ') : 'Closed')
    $('frame').replaceChildren(frame.canvas)
    $('button').textContent = origin(box)
    $('menu').textContent = origin(menu)
    const columns = new Set(cards.map((card) => getBox(card)[0])).size
    $('columns').textContent = columns + (columns === 1 ? ' column' : ' columns')
    $('card').textContent = getBox(cards[0])[2] + ' px'
    $('warnings').textContent = frame.warnings.join(' · ') || 'No layout warnings'
    $('number').textContent = String(++number)
    $('toggle').setAttribute('aria-expanded', String(open))
    $('toggle').textContent = open ? 'Close Categories' : 'Open Categories'
    const verified = menu && verify(new Int32Array(box), new Int32Array(menu), 8, 1, 1) === 1
    $('result').textContent = !menu
      ? 'Ready to open'
      : verified
        ? 'Verified · 8 px below'
        : 'Unexpected position'
    $('result').dataset.status = !menu ? 'Ready' : verified ? 'Checked' : 'Rejected'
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
    $('result').dataset.status = 'Rejected'
    const mismatch = verify(Int32Array.from(getBox(control)), new Int32Array([0, 0, 264, 146]), 8, 1, 1)
    $('result').textContent = mismatch === 0 ? 'Rejected · menu at (0, 0)' : 'Unexpected result'
  }
  $('source').textContent = original
  $('stack').onchange = $('feature').onchange = () => {
    const extra = ($('stack').checked ? stacked : '') + ($('feature').checked ? featured : '')
    style.textContent = initial + extra
    $('source').textContent = original.replace('</style>', extra + '</style>')
    $('copy').textContent = 'Copy HTML'
    draw()
  }
  $('save').onclick = () => {
    const link = document.createElement('a')
    link.download = 'vein-' + $('width').value + '.png'
    link.href = frame.canvas.toDataURL('image/png')
    link.click()
  }
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('source').textContent)
      $('copy').textContent = 'Copied'
    } catch {
      const range = document.createRange()
      range.selectNodeContents($('source'))
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      $('copy').textContent = 'Selected'
    }
  }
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
