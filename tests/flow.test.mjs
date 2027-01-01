import test from 'node:test'
import assert from 'node:assert/strict'
import { Session, parseDoc } from '../lib/session.mjs'
import { stylesheet } from '../lib/style.mjs'
const rect = (s, sel) => s.frame.elements.get(s.doc.querySelector(sel))?.box

test('PNG buffers belong to the caller across cache hits, eviction and mutable canvas access', () => {
  for (const width of [128, 2049]) {
    const source = '<div style="background:red;width:100px;height:64px">Original</div>'
    const s = new Session(source, 'test', width, 1024)
    const frame = s.frame
    const first = frame.png()
    const expected = Buffer.from(first)
    first.fill(0)
    const repeat = frame.png()
    assert.deepEqual(repeat, expected)
    repeat.fill(1)
    assert.deepEqual(frame.png(), expected)
    s.doc.querySelector('div').textContent = 'Replacement'
    s.refresh()
    assert.notDeepEqual(s.frame.png(), expected)
    assert.deepEqual(frame.png(), expected)
    const ctx = frame.canvas.getContext('2d')
    assert.deepEqual(frame.png(), expected)
    ctx.clearRect(0, 0, 64, 64)
    assert.notDeepEqual(frame.png(), expected)
    ctx.fillRect(0, 0, 64, 64)
    assert.deepEqual(
      frame.png(),
      frame.canvas.toBuffer('image/png', { compressionLevel: 1, filters: 8 }),
    )
  }
})

test('large PNGs above the cache limit redraw after another turn and DOM edits', async () => {
  const words = Array.from({ length: 1700 }, (_, i) => (i * 5345637).toString(36))
  const s = new Session(
    '<p style="font-size:26px;line-height:30px">' + words.join(' ') + '</p>',
    'test',
    2560,
    1440,
  )
  const saved = s.frame
  const expected = saved.png()
  assert.ok(expected.length > 256 * 1024)
  await new Promise((resolve) => setImmediate(resolve))
  s.doc.querySelector('p').textContent = 'Replacement'
  s.refresh()
  assert.notDeepEqual(s.frame.png(), expected)
  assert.deepEqual(saved.png(), expected)
  assert.deepEqual(saved.canvas.toBuffer('image/png', { compressionLevel: 1, filters: 8 }), expected)
})

test('lazy captures trim long runs without losing visible words, underlines or later reflow', () => {
  const block =
    '<style>body{margin:0}p{margin:0;line-height:20px;font-family:monospace;text-decoration:underline}</style><p>'
  const html = block + 'word '.repeat(60000) + '</p><a href="/">More</a>'
  const s = new Session(html, 'test', 200, 103)
  const first = s.frame
  assert.ok(s.observe().controls[0].box[1] > 100000)
  assert.equal(first.rasterized, false)
  s.resize(420, 403)
  for (const [frame, width, height] of [
    [first, 200, 103],
    [s.frame, 420, 403],
  ]) {
    const reference = new Session(block + 'word '.repeat(500) + '</p>', 'test', width, height)
    assert.ok(frame.png().equals(reference.frame.png()))
  }
})

test('non-interactive ancestors and empty controls cannot dispatch through descendants', () => {
  for (const prefix of [
    '<div style="pointer-events:none">',
    '<fieldset disabled>',
    '<fieldset disabled><legend>First</legend><legend>',
  ]) {
    const s = new Session(
      prefix + '<button popovertarget="x"><span>Go</span></button><div popover id="x">Panel</div>',
    )
    const control = s.observe().controls[0]
    assert.equal(control.actionable, false)
    assert.equal(s.act(control.ref).status, 'not_actionable')
  }
  const empty = new Session(
    '<button style="width:0;height:0;padding:0" popovertarget="x"><span>Child</span></button>',
  )
  assert.equal(empty.observe().controls[0].actionable, false)
  const s = new Session(
    '<fieldset disabled><legend><button popovertarget="x">Go</button></legend></fieldset><div popover id="x">Panel</div>',
  )
  assert.equal(s.observe().controls[0].actionable, true)
})

test('inline text, links and punctuation share a line and keep distinct hit boxes', () => {
  const s = new Session('<p>Read <a href="/a">this</a>, <b>then</b> <a href="/b">that</a>.</p>')
  const [a, b] = s.observe().controls
  assert.deepEqual([a.name, b.name], ['this', 'that'])
  assert.notEqual(a.ref, b.ref)
  const p = rect(s, 'p')
  assert.equal(a.box[1], p[1])
  assert.equal(p[3], a.box[3])
  assert.equal(b.box[1], p[1])
  assert.ok(a.box[0] > p[0] && b.box[0] > a.box[0] + a.box[2])
  assert.ok(s.frame.front(s.doc.querySelector('a')))
  const wrapped = new Session('<p style="width:55px;line-height:20px">Hello <a href="/">world</a>!</p>')
  assert.equal(rect(wrapped, 'a')[1], rect(wrapped, 'p')[1] + 20)
  assert.equal(rect(wrapped, 'p')[3], 40)
})
test('positive margins collapse between blocks and stay inside padded containers', () => {
  const s = new Session(
    '<div style="padding:10px"><p style="margin:12px 0">A</p><p style="margin:15px 0">B</p></div>',
  )
  const a = rect(s, 'p')
  assert.equal(a[1], rect(s, 'div')[1] + 22)
  assert.equal(rect(s, 'p+p')[1], a[1] + a[3] + 15)
})
test('indexed selectors preserve cascade order, importance and hidden content', () => {
  const doc = parseDoc(
    '<style>.a{color:red}[title]{color:blue}.b{color:green!important}</style><p class="a" title>Test</p><p class="b a" title style="color:black">More</p>',
  )
  const style = stylesheet(doc, new Set())
  assert.equal(style(doc.querySelector('p')).color, 'blue')
  assert.equal(style(doc.querySelector('p+p')).color, 'green')
  const s = new Session(
    '<style>.sr{clip-path:inset(50%)} .x{position:absolute;left:-20px}</style><a class="sr" href="/">Hidden</a><div class="x">Outside</div>',
  )
  assert.equal(s.observe().controls.length, 0)
  assert.equal(rect(s, '.x')[0], -20)
})
test('HTML normalization preserves entities, script text and implicit table rows', () => {
  const doc = parseDoc(
    '<title>A &amp; B</title><table><tr><td data-x="a&amp;b">&lt;x&gt;</td></tr></table><script>const x="&amp;"</script>',
  )
  assert.equal(doc.title, 'A & B')
  assert.equal(doc.querySelector('tbody td').getAttribute('data-x'), 'a&b')
  assert.equal(doc.querySelector('td').textContent, '<x>')
  assert.equal(doc.querySelector('script').textContent, 'const x="&amp;"')
  assert.throws(() => parseDoc('x'.repeat(4194305)), /document budget/)
  assert.throws(() => parseDoc('x'.repeat(2097153)), /text budget/)
})
test('reused paint storage keeps prior captures intact and offscreen nodes queryable', () => {
  const red = new Session(
    '<body style="background:red"><div style="height:1000px"></div><a href="/">below</a></body>',
  )
  const before = red.frame.png()
  const blue = new Session('<body style="background:blue">blue</body>')
  assert.notDeepEqual(blue.frame.png(), before)
  assert.deepEqual(red.frame.png(), before)
  assert.ok(rect(red, 'a')[1] > 800)
  assert.equal(red.frame.front(red.doc.querySelector('a')), false)
})

test('custom properties inherit computed values, with nested fallbacks and local overrides', () => {
  const s = new Session(`
    <style>
      :root { --Width: 90px; --width: 12px; --pair: 3px 6px }
      html { --Width: 5px }
      section { padding-top: 1px; --saved: var(--missing, var(--Width)); --ink: green !important }
      div { width: var(--absent, var(--saved, 20px)); height: var(--width);
            background: var(--ink); margin: var(--pair); margin-left: 10px }
    </style>
    <section style="--ink:red">
      <div style="--Width:40px;--ink:blue">A</div>
      <div>B</div>
    </section>`)
  const first = rect(s, 'div')
  const next = rect(s, 'div + div')
  assert.deepEqual(first, [18, 12, 90, 12])
  assert.deepEqual(next, [18, 27, 90, 12])
  const ctx = s.frame.canvas.getContext('2d')
  const pixel = ([x, y]) => [...ctx.getImageData(x + 50, y + 5, 1, 1).data]
  assert.deepEqual(pixel(first), [0, 0, 255, 255])
  assert.deepEqual(pixel(next), [0, 128, 0, 255])
  assert.ok(!s.frame.warnings.includes('unsupported selector :root'))
})

test('cyclic variables are invalid even through fallbacks, while other values still resolve', () => {
  const doc = parseDoc(`<div style="
    --a:var(--b, var(--c)); --b:var(--a); --c:var(--b, red); --good:var(--c, blue);
    --loop:var(--good, var(--loop)); color:var(--loop, var(--good));
    padding:var(--unset, 4px var(--gap)); --gap:8px; font-family:'var(--good)';
    width:var(--unknown); height:var(--a, 11px)"></div>`)
  const style = stylesheet(doc, new Set())(doc.querySelector('div'))
  assert.equal(style.color, 'blue')
  assert.equal(style.height, '11px')
  assert.equal(style.width, undefined)
  assert.deepEqual([style['padding-left'], style['padding-bottom']], ['8px', '4px'])
  assert.equal(style['font-family'], '"var(--good)"')
})

test('custom property chains have a bounded resolution depth', () => {
  const chain = Array.from({ length: 130 }, (_, i) => `--v${i}:var(--v${i + 1})`).join(';')
  const doc = parseDoc(`<div style="${chain};--v130:1px"></div>`)
  const style = stylesheet(doc, new Set())
  assert.throws(() => style(doc.querySelector('div')), /CSS variable depth exceeded/)
})

test('frame resources ignore inert templates and rescan the current DOM', () => {
  const s = new Session(`<template><style>main{width:40px}</style><script></script><img></template>
    <style>main{width:60px}</style><main>Hello</main><template><style>main{width:80px}</style></template>`)
  assert.deepEqual(s.frame.warnings, [])
  assert.equal(rect(s, 'main')[2], 60)
  s.doc.body.innerHTML =
    '<section hidden><script></script><link rel="alternate StyleSheet"><style>main{width:70px}</style></section><main>Hello</main>'
  s.refresh()
  assert.equal(rect(s, 'main')[2], 70)
  assert.deepEqual(s.frame.warnings, ['scripts inert in vein', 'external styles and media not rendered'])
})

test('fixed text wraps and clips exactly like measured text even after DOM edits', () => {
  for (const align of ['left', 'center', 'right']) {
    const page = (width) =>
      new Session(
        `<style>body{width:100px;margin:0}
      div{height:68px;width:${width};box-sizing:border-box;overflow:hidden;padding:4px;
      font-size:14px;line-height:18px;text-decoration:underline;text-align:${align};color:blue}</style>
      <div>Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu</div>`,
        'about:blank',
        120,
        96,
      )
    const deferred = page('100px')
    const eager = page('100%')
    assert.deepEqual(rect(deferred, 'div'), [0, 0, 100, 68])
    assert.deepEqual(rect(deferred, 'div'), rect(eager, 'div'))
    assert.equal(deferred.frame.rasterized, false)
    deferred.doc.querySelector('div').textContent = 'Changed'
    deferred.doc.querySelector('style').remove()
    const png = deferred.frame.png()
    assert.deepEqual(png, eager.frame.png())
    assert.deepEqual(deferred.frame.png(), png)
    assert.ok(
      deferred.frame.canvas
        .getContext('2d')
        .getImageData(0, 0, 100, 68)
        .data.some((v) => v !== 255),
    )
  }
})

test('percentage minimum can widen fixed text beyond one absolute length', () => {
  const s = new Session(
    '<section style="display:grid;grid-template-columns:10000px 10000px"><b style="grid-column:span 2;width:40px;height:30px;min-width:100%">Label</b></section>',
    'about:blank',
    120,
    96,
  )
  assert.equal(rect(s, 'b')[2], 20000)
  assert.doesNotThrow(() => s.frame.png())
})

test('PNG reuse never aliases an exposed canvas or a saved frame', () => {
  const frame = (color) =>
    new Session(`<body style="margin:0;background:${color}">`, 'about:blank', 64, 48).frame
  const red = frame('red')
  const saved = red.png()
  const blue = frame('blue')
  const expected = blue.png()
  assert.notDeepEqual(saved, expected)
  assert.deepEqual(red.png(), saved)
  const exposed = red.canvas
  exposed.getContext('2d').fillRect(0, 0, 32, 32)
  const edited = red.png()
  assert.notDeepEqual(edited, saved)
  assert.deepEqual(blue.png(), expected)
  assert.deepEqual(frame('red').png(), saved)
  assert.deepEqual(red.png(), edited)
  assert.equal(red.canvas, exposed)
  assert.notEqual(blue.canvas, exposed)
  assert.deepEqual(blue.png(), expected)
})

test('headings scale with their parent and preserve paired fractional margins', () => {
  const s = new Session(`<style>body{margin:0;font-size:20px}h1,h2,h3{line-height:1}</style>
    <h1>First</h1><h2>Second</h2><h3>Third</h3>`)
  assert.equal(rect(s, 'h1')[3], 40)
  assert.equal(rect(s, 'h2')[3], 30)
  assert.equal(rect(s, 'h3')[3], 23)
  const pair = new Session(
    '<style>body{margin:0}div{height:10px;margin:1.44px 0}</style><div></div><section></section>',
  )
  assert.equal(rect(pair, 'div')[1], 1)
  assert.equal(rect(pair, 'section')[1], 13)
})
