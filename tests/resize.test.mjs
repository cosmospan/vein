import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session, openSession } from '../index.mjs'
import { catalog, viewports } from './bench-catalog.mjs'
import { viewport } from '../lib/schema.mjs'
import { parseViewport } from '../lib/viewport.mjs'

test('standalone viewport validation matches job bounds and snapshots input before I/O', async () => {
  for (const value of [
    null,
    [],
    {},
    '800',
    { width: 300 },
    { width: 1, height: 2, scale: 3 },
    ...[0, -1, 1.2, Infinity, NaN, '3', 4097, undefined].flatMap((n) => [
      { width: n, height: 1 },
      { width: 4096, height: n },
    ]),
  ]) {
    assert.equal(viewport.safeParse(value).success, false)
    await assert.rejects(openSession('missing.html', value), /bad viewport/)
  }
  for (const value of [
    { width: 1, height: 4096 },
    { width: 4096, height: 1 },
  ])
    assert.deepEqual(parseViewport(value), viewport.parse(value))
  const size = { width: 390, height: 500 }
  const opening = openSession('examples/directory.html', size)
  size.width = 0
  assert.deepEqual((await opening).observe().viewport, { width: 390, height: 500 })
})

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

test('observations and placement results cannot change live geometry or warnings', async () => {
  const s = await openSession('examples/directory.html')
  const view = s.observe()
  view.controls[0].box.fill(-1)
  view.warnings.push('external')
  assert.ok(s.observe().controls[0].box[2] > 0)
  assert.ok(!s.observe().warnings.includes('external'))
  const result = s.act(view.controls[0].ref, { selector: '#menu', below: true, gap: 8 })
  assert.equal(result.status, 'verified')
  result.observed.fill(0)
  assert.equal(s.frame.elements.get(s.doc.querySelector('#menu')).box[2], 264)
})

test('failed name normalization rolls back a resize before publishing its snapshot', () => {
  const s = new Session('<button popovertarget="x">Open</button><div id="x" popover>Panel</div>')
  const before = s.observe(),
    frame = s.frame
  const button = s.doc.querySelector('button')
  button.setAttribute('aria-label', 'x'.repeat(4194305))
  assert.throws(() => s.resize(800, 400), /4 MiB/)
  button.removeAttribute('aria-label')
  assert.equal(s.frame, frame)
  assert.deepEqual(s.observe(), before)
  assert.ok(s.act(before.controls[0].ref).dispatched)
})

test('control truncation is reported only when a control is omitted', () => {
  const links = '<a href="/">Next</a>'.repeat(256)
  for (const extra of ['<p>footer</p>', '<button>End</button>']) {
    const view = new Session(links + extra).observe()
    assert.equal(view.controls.length, 256)
    assert.equal(view.limitReached, extra.startsWith('<button'))
  }
})

test('tag plans preserve viewport units, inheritance, inline overrides and warnings', () => {
  const css =
    '<style>html{font-size:20px}section{font-size:150%}p{width:2em;height:2rem}aside{width:5ch}</style>'
  for (const [root, inline, w, h] of [
    ['', '', 60, 40],
    ['', 'font-size:12px', 24, 40],
    ['font-size:10px', '', 30, 20],
    ['', '', 60, 40],
  ]) {
    const s = new Session(
      '<html style="' +
        root +
        '">' +
        css +
        '<section style="' +
        inline +
        '"><p>Label</p><aside></aside></section></html>',
    )
    assert.deepEqual(s.frame.elements.get(s.doc.querySelector('p')).box.slice(2), [w, h])
    assert.ok(s.frame.warnings.includes('unsupported horizontal length'))
  }
  for (const size of [400, 800, 400]) {
    const s = new Session('<style>div{width:10vw}</style><div></div>', 'example', size, 300)
    assert.equal(s.frame.elements.get(s.doc.querySelector('div')).box[2], size / 10)
  }
})

test('repeated descriptors preserve margins, nested grid offsets, wrapping and pixels', () => {
  const css =
    '<style>p{font-size:14px;line-height:20px;background:#eeeeee}section{display:grid;grid-template-columns:1fr 2fr}a{display:block}</style>'
  const rows = Array.from(
    { length: 40 },
    (_, i) =>
      '<p>' +
      ('Line ' + i + ' ').repeat((i % 4) + 1) +
      '</p><section><a href="#">' +
      i +
      '</a><p>Longer label</p></section>',
  ).join('')
  const cached = new Session(css + rows, 'test', 180, 700)
  // An inline declaration on every node makes each computed style distinct.
  const independent = new Session(
    css + rows.replace(/<(p|section|a)\b/g, '<$1 style="opacity:1"'),
    'test',
    180,
    700,
  )
  const boxes = (s) => Array.from(s.frame.elements.values(), (item) => item.box)
  assert.deepEqual(boxes(cached), boxes(independent))
  assert.ok(cached.frame.png().equals(independent.frame.png()))
})

test('non-breaking spaces between inline fragments remain visible', () => {
  const x = (text) => {
    const s = new Session('<span>left</span>' + text + '<a href="#">right</a>')
    return s.observe().controls[0].box[0]
  }
  assert.ok(x('&nbsp;&nbsp;') > x(' '))
})

test('reused descriptors isolate calc offsets, leaf modes, warnings and previously held frames', () => {
  const html = (body) => '<style>main{width:60%;line-height:20px}section{width:50%}</style>' + body
  const original = new Session(html('<main>Before</main>'))
  const expected = original.frame.png()
  for (let i = 0; i < 5; i++) {
    const computed = new Session('<main style="width:calc(60% - 30px)"></main>')
    assert.equal(computed.frame.elements.get(computed.doc.querySelector('main')).box[2], 728)
    for (const content of ['Text', '<section>Child</section>', 'Text with more words']) {
      const s = new Session(html('<main>' + content + '</main>'))
      const main = s.doc.querySelector('main')
      assert.equal(s.frame.elements.get(main).box[2], 758)
      assert.equal(s.frame.elements.get(main).box[3], 20)
    }
    const unsupported = new Session('<style>main{align-items:baseline}</style><main></main>')
    assert.ok(unsupported.frame.warnings.includes('unsupported align-items'))
  }
  assert.deepEqual(original.frame.png(), expected)
})

test('scalar ambiguity takes precedence over output limits', () => {
  const s = new Session(
    '<div hidden>' + 'X'.repeat(262145) + '</div><div hidden>Second</div><h1>Hi</h1>',
  )
  const result = s.extract({ a: 'div', b: { selector: 'div', all: true }, c: 'h1' })
  assert.equal(result.errors.a, 'ambiguous')
  assert.equal(result.errors.b, 'output_limit')
  assert.equal(result.data.c, 'Hi')
  assert.throws(() => s.extract({ a: { selector: 'div', attr: ['href'] } }), /attribute/)
})
