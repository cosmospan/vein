import test from 'node:test'
import assert from 'node:assert/strict'
import { Session, parseDoc } from '../lib/session.mjs'
import { stylesheet } from '../lib/style.mjs'
const rect = (s, sel) => s.frame.elements.get(s.doc.querySelector(sel))?.box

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
