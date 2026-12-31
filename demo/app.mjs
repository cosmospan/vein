import { render } from '../lib/render.mjs'
import { boot, verify, clean, field } from './wasm.mjs'
import { layoutHTML, layoutHash, parseLayout, playground } from '../examples/layout.mjs'
const $ = (id) => document.getElementById(id)
function copyButton(id, target, fallback) {
  const button = $(id)
  const label = button.textContent
  let timer
  button.onclick = async () => {
    const value = target.textContent
    try {
      await navigator.clipboard.writeText(value)
      if (target.textContent !== value) return
      button.textContent = 'Copied'
    } catch {
      if (target.textContent !== value) return
      fallback?.()
      const range = document.createRange()
      range.selectNodeContents(target)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      button.textContent = 'Selected'
    }
    clearTimeout(timer)
    timer = setTimeout(() => (button.textContent = label), 1800)
  }
  return () => {
    button.textContent = label
    clearTimeout(timer)
  }
}

async function start() {
  await boot(Uint8Array.from(atob(BINARY), (c) => c.charCodeAt(0)))
  const resetHTML = copyButton('copy', $('source'))
  const resetCommand = copyButton('copy-command', $('command'))
  const resetLink = copyButton('share', $('link'), () => {
    $('link').hidden = false
  })
  let menuMode,
    frame,
    number = 0,
    doc
  function restore() {
    $('notice').textContent = ''
    let settings
    if (location.hash) {
      try {
        settings = parseLayout(location.hash)
      } catch {
        $('notice').textContent = 'Invalid playground link. Showing the default layout.'
      }
    }
    $('width').value = String(settings?.width ?? (matchMedia('(max-width: 620px)').matches ? 390 : 1280))
    $('stack').checked = settings?.stack ?? false
    $('feature').checked = settings?.feature ?? false
    menuMode = settings?.menu ?? 'closed'
    draw(false)
  }
  const getBox = (el) => frame.elements.get(el)?.box
  function draw(update = true) {
    const settings = {
      width: +$('width').value,
      menu: menuMode,
      stack: $('stack').checked,
      feature: $('feature').checked,
    }
    const open = menuMode !== 'closed'
    const hash = layoutHash(settings)
    const source = layoutHTML(FIXTURE, settings)
    if (update) {
      $('notice').textContent = ''
      if (location.protocol === 'https:' || location.protocol === 'http:')
        history.replaceState(null, '', hash)
    }
    $('link').textContent = playground + hash
    $('link').hidden = true
    $('command').textContent = 'node examples/replay.mjs "' + hash + '"'
    resetLink()
    resetCommand()
    if (source !== $('source').textContent) {
      doc = new DOMParser().parseFromString(source, 'text/html')
      $('source').textContent = source
      resetHTML()
    }
    const cards = [...doc.querySelectorAll('article')]
    const control = doc.querySelector('button'),
      target = doc.querySelector('#menu')
    $('regression').textContent = menuMode === 'origin' ? 'Restore anchor' : 'Test menu at (0, 0)'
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
        : 'Rejected · menu at (' + origin(menu) + ')'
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
    menuMode = menuMode === 'closed' ? 'open' : 'closed'
    draw()
  }
  $('toggle').onclick = toggle
  $('width').onchange = $('stack').onchange = $('feature').onchange = () => draw()
  $('regression').onclick = () => {
    menuMode = menuMode === 'origin' ? 'open' : 'origin'
    draw()
  }
  window.addEventListener('hashchange', restore)
  restore()
  $('save').onclick = () => {
    const link = document.createElement('a')
    link.download = 'vein-' + $('width').value + '.png'
    link.href = frame.canvas.toDataURL('image/png')
    link.click()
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
}
start().catch((e) => {
  $('result').textContent = e.message
  console.error(e)
})
