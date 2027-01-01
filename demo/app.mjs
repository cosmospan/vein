import { render } from '../lib/render.mjs'
import { boot, checkPlacement, clean, field } from './wasm.mjs'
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

function reportPlacement(box, menu) {
  const check = menu && checkPlacement(box, menu, { gap: 8 })
  const detail = check?.placement
  const mismatch = detail && !check.verified
  $('target-row').hidden = $('delta-row').hidden = !detail
  $('diagnosis').hidden = !mismatch
  $('expected').hidden = !mismatch || !$('outline').checked
  $('result').dataset.status = !menu ? 'Ready' : check.verified ? 'Checked' : 'Rejected'
  $('result').textContent = !menu
    ? 'Ready to open'
    : check.verified
      ? 'Verified · 8 px below'
      : 'Rejected · off target'
  if (!detail) return null
  $('target').textContent = detail.expectedOrigin.join(', ')
  $('delta').textContent = detail.delta.join(', ') + ' px'
  if (!mismatch) return check
  const [dx, dy] = detail.delta
  const deviations = []
  if (dx) deviations.push(Math.abs(dx) + ' px ' + (dx < 0 ? 'right' : 'left'))
  if (dy) deviations.push(Math.abs(dy) + ' px ' + (dy < 0 ? 'down' : 'up'))
  $('why').textContent = 'Move the menu ' + deviations.join(' and ') + ' to align it with the button.'
  const [x, y] = detail.expectedOrigin
  const [, , w, h] = menu
  const canvas = $('scene').querySelector('canvas')
  Object.assign($('expected').style, {
    left: (100 * x) / canvas.width + '%',
    top: (100 * y) / canvas.height + '%',
    width: (100 * w) / canvas.width + '%',
    height: (100 * h) / canvas.height + '%',
  })
  return check
}

async function start() {
  await boot(Uint8Array.from(atob(BINARY), (c) => c.charCodeAt(0)))
  const resetHTML = copyButton('copy', $('source'))
  const resetReport = copyButton('copy-report', $('layout-report'))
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
    $('scene').style.maxWidth = settings.width + 'px'
    $('scene').replaceChildren(frame.canvas, $('expected'))
    $('button').textContent = origin(box)
    $('menu').textContent = origin(menu)
    const columns = new Set(cards.map((card) => getBox(card)[0])).size
    $('columns').textContent = columns + (columns === 1 ? ' column' : ' columns')
    $('card').textContent = getBox(cards[0])[2] + ' px'
    $('warnings').textContent = frame.warnings.join(' · ') || 'No layout warnings'
    $('number').textContent = String(++number)
    $('toggle').setAttribute('aria-expanded', String(open))
    $('toggle').textContent = open ? 'Close Categories' : 'Open Categories'
    const placement = reportPlacement(box, menu)
    // Export layout coordinates, independent of the preview's CSS zoom.
    $('layout-report').textContent = JSON.stringify(
      {
        engine: 'vein',
        backend: 'wasm',
        viewport: { width: settings.width, height: 800 },
        replay: hash,
        button: box,
        menu: menu ?? null,
        verified: placement?.verified ?? null,
        placement: placement?.placement ?? null,
        cards: cards.map(getBox),
        warnings: frame.warnings,
      },
      null,
      2,
    )
    resetReport()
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
  $('outline').onchange = () => {
    $('expected').hidden = !$('outline').checked || $('diagnosis').hidden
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
