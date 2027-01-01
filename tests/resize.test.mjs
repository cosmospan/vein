import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session, openSession } from '../index.mjs'
import { catalog, viewports } from './bench-catalog.mjs'

function compare(session, html, width, height) {
  const fresh = new Session(html, 'about:blank', width, height)
  const view = session.resize(width, height)
  assert.deepEqual(view.viewport, { width, height })
  assert.deepEqual(view.warnings, fresh.frame.warnings)
  const boxes = (s) => Array.from(s.frame.elements.values(), (item) => item.box)
  assert.deepEqual(boxes(session), boxes(fresh))
  assert.ok(session.frame.png().equals(fresh.frame.png()))
}

test('responsive catalog matches a fresh layout and capture at every width', () => {
  const s = new Session(catalog)
  const old = s.frame
  for (const width of [...viewports, 390]) compare(s, catalog, width, 450)
  assert.equal(old.rasterized, false)
  assert.ok(old.png().equals(new Session(catalog).frame.png()))
})

test('resizing keeps the popover open, retires refs and preserves the previous frame', async () => {
  const s = await openSession('examples/directory.html')
  const before = s.observe()
  assert.equal(s.act(before.controls[0].ref).status, 'unverified')
  const opened = s.observe()
  const frame = s.frame
  const resized = s.resize(900, 600)
  assert.equal(s.act(opened.controls[0].ref).status, 'stale_ref')
  assert.deepEqual(s.frame.elements.get(s.doc.querySelector('#menu')).box, [636, 224, 264, 146])
  assert.equal(frame.png().readUInt32BE(16), 1280)
  assert.equal(s.frame.png().readUInt32BE(16), 900)
  assert.equal(s.act(resized.controls[0].ref, { selector: '#menu' }).status, 'not_visible')
})

test('failed reflow leaves the viewport, frame, snapshot and references intact', () => {
  const s = new Session(
    '<style>@media(max-width:500px){section{position:fixed;position-anchor:--missing}}</style><button popovertarget="m">Open</button><div popover id="m">Content</div><section>Visible</section>',
  )
  const frame = s.frame,
    view = s.observe()
  for (const args of [[], [500], [4097, 1], [1, 0], [300.5, 300], [390, 600]]) {
    assert.throws(() => s.resize(...args), /viewport|anchor/)
    assert.equal(s.frame, frame)
    assert.equal(s.snapshot, view.snapshot)
    assert.deepEqual([s.W, s.H], [1280, 800])
  }
  assert.equal(s.act(view.controls[0].ref).dispatched, true)
})

test('text and style reuse respects inheritance, selector matches, inline edits and media', () => {
  const html = `<style>
  main{--w:62px}section{font-family:monospace;font-size:12px}
  section.wide{--w:94px}div{width:var(--w);line-height:14px}
  #x+div{color:blue}#x{font-weight:bold} [data-red]{color:red}
  @media(max-width:500px){section{font-size:17px}#x{line-height:21px}}
  </style><main><section><div id=x>Short text repeated</div><div>Short text repeated</div><div data-red>Short text repeated</div></section><section class="wide"><div>Short text repeated</div></section></main>`
  const s = new Session(html)
  for (const width of [800, 480, 800]) compare(s, html, width, 480)
  const leaf = s.doc.querySelector('#x')
  leaf.textContent = 'A newly edited sentence wraps onto many lines'
  leaf.setAttribute('style', 'font-size:18px;line-height:23px')
  compare(s, s.doc.documentElement.outerHTML, 800, 480)
  leaf.setAttribute('style', 'font-family:Arial;font-weight:400')
  compare(s, s.doc.documentElement.outerHTML, 800, 480)
  s.refresh()
  compare(s, s.doc.documentElement.outerHTML, 480, 480)
})

test('repeated styles still debit CSS application and variable budgets', () => {
  const siblings = '<div></div>'.repeat(1600)
  assert.throws(
    () => new Session('<style>div{' + 'height:1px;'.repeat(630) + '}</style>' + siblings),
    /CSS application budget/,
  )
  assert.throws(
    () =>
      new Session('<style>body{--v:' + 'a'.repeat(3000) + '}div{--copy:var(--v)}</style>' + siblings),
    /CSS variable budget/,
  )
})

test('short labels and mixed whitespace agree with Blood and preserve snapshot digests', async () => {
  const { clean } = await import('../lib/core.mjs')
  const { wasmBindings } = await import('../lib/abi.mjs')
  const { readFileSync } = await import('node:fs')
  const { createHash } = await import('node:crypto')
  const wasm = wasmBindings(readFileSync('runtime/vein.wasm'))
  for (const s of [
    'Record 42',
    ' hello',
    'trailing ',
    'line\n',
    'a  b',
    'a\t\rb',
    '\ud800',
    'a\x00b',
    'a\u00a0b',
    '',
    'x'.repeat(513),
    ...Array.from({ length: 128 }, (_, n) => 'A ' + String.fromCharCode(n) + ' z'),
  ]) {
    const bytes = Buffer.from(s),
      out = Buffer.alloc(bytes.length)
    const length = wasm.text(bytes, out)
    assert.equal(clean(s), out.toString('utf8', 0, length))
  }
  assert.throws(() => clean('a'.repeat(4194305)), /4 MiB/)
  const s = new Session('<button>Save →</button>')
  assert.equal(
    s.digest,
    createHash('sha256')
      .update(s.doc.documentElement.outerHTML + '[]')
      .digest('hex'),
  )
})
