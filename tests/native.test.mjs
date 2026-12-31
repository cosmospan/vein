import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Session } from '../lib/session.mjs'
import { openSession, run } from '../lib/run.mjs'
import { clean, layout, outcome, paint } from '../lib/core.mjs'
import { loadImage, createCanvas } from '@napi-rs/canvas'
const page = 'examples/directory.html',
  job = JSON.parse(await readFile('examples/job.json'))
test('native CSS regression uses real HTML, named anchors and exact coordinates', async () => {
  const s = await openSession('examples/overlay.html')
  const box = (id) => s.frame.elements.get(s.doc.querySelector(id)).box
  assert.deepEqual(box('button'), [827, 261, 109, 32])
  assert.deepEqual(box('#panel'), [536, 297, 400, 280])
  assert.equal(outcome(box('button'), [0, 0, 400, 280], { below: true }).status, 'placement_mismatch')
})
test('Blood reports signed offsets and applies tolerance independently on both axes', () => {
  const button = [20, 30, 80, 24]
  const panel = [21, 57, 100, 40]
  const left = { below: true, edge: 'left' }
  const check = outcome(button, panel, left)
  assert.equal(check.status, 'verified')
  assert.deepEqual(check.placement, {
    edge: 'left',
    expectedGap: 4,
    observedGap: 3,
    tolerance: 1,
    expectedOrigin: [20, 58],
    delta: [1, -1],
  })
  assert.deepEqual(panel, [21, 57, 100, 40])
  assert.equal(outcome(button, panel, { ...left, tolerance: 0 }).status, 'placement_mismatch')
  assert.equal(outcome(button, [18, 58, 100, 40], left).status, 'placement_mismatch')
  const right = outcome(button, panel, { below: true, gap: -6, tolerance: 21 })
  assert.equal(right.status, 'verified')
  assert.deepEqual(right.placement.expectedOrigin, [0, 48])
  assert.deepEqual(right.placement.delta, [21, 9])
  for (const unmeasured of [
    outcome(button, null, left),
    outcome(button, panel, { selector: '#menu' }),
    outcome(button, panel),
    outcome(button, [0, 0, 0, 0], left),
  ]) {
    assert.ok(!('placement' in unmeasured))
  }
})

test('invalid expectations leave the current frame and control reference usable', async () => {
  const session = await openSession(page)
  const before = session.observe()
  const ref = before.controls[0].ref
  for (const options of [
    { gap: 8 },
    { edge: 'left', below: false },
    { tolerance: 0 },
    { below: true, tolerance: 1025 },
    { below: true, tolerance: -1 },
    { below: true, gap: 0.5 },
    { below: true, edge: 'other' },
    { below: true, unknown: 1 },
  ]) {
    const expect = { selector: '#menu', ...options }
    assert.throws(() => session.act(ref, expect))
    assert.equal(session.snapshot, before.snapshot)
    assert.equal(session.opened.size, 0)
    await assert.rejects(run(page, { ...job, expect }))
  }
  const action = session.act(ref, { ...job.expect, tolerance: 0 })
  assert.equal(action.status, 'verified')
  assert.deepEqual(action.placement.delta, [0, 0])
  const wrong = await run(page, { ...job, expect: { ...job.expect, selector: 'h1' } })
  assert.equal(wrong.action.status, 'unexpected_target')
  assert.ok(!('placement' in wrong.action))
})

test('native action changes painted pixels and invalidates previous references', async () => {
  const s = await openSession(page)
  const first = s.observe(),
    old = s.frame.png(),
    ref = first.controls[0].ref
  assert.equal(s.act(ref, job.expect).status, 'verified')
  const opened = s.frame.png()
  assert.equal(s.act(ref, job.expect).status, 'stale_ref')
  const pixel = async (png) => {
    const image = await loadImage(png)
    assert.equal(image.width, 1280)
    const context = createCanvas(1280, 800).getContext('2d')
    context.drawImage(image, 0, 0)
    return Array.from(context.getImageData(910, 240, 1, 1).data)
  }
  assert.deepEqual(await pixel(old), [244, 245, 247, 255])
  assert.deepEqual(await pixel(opened), [23, 32, 44, 255])
  const close = s.act(s.observe().controls[0].ref, job.expect)
  assert.equal(close.status, 'not_visible')
  assert.deepEqual(s.frame.png(), old)
})
test('wrong placement, wrong target, missing check and ambiguous control cannot pass', async () => {
  assert.equal(
    (await run(page, { ...job, expect: { ...job.expect, gap: 40 } })).action.status,
    'placement_mismatch',
  )
  assert.equal(
    (await run(page, { ...job, expect: { selector: 'h1' } })).action.status,
    'unexpected_target',
  )
  assert.equal((await run(page, { click: 'button' })).action.status, 'unverified')
  await assert.rejects(run(page, { click: 'button,a' }), /expected one/)
})
test('disabled, covered, offscreen and cross-document references', async () => {
  const s = await openSession(page)
  const r = s.observe().controls[0].ref
  for (const html of [
    '<button disabled popovertarget="x">A</button>',
    '<button popovertarget="x">A</button><div style="position:fixed;top:0;left:0;height:90px">Cover</div>',
    '<button style="position:fixed;top:2300px" popovertarget="x">A</button>',
  ]) {
    const x = new Session(html + '<div popover id="x">Panel</div>')
    assert.equal(x.act(r).status, 'stale_ref')
    assert.equal(x.act(x.observe().controls[0].ref).status, 'not_actionable')
  }
})
test('extraction retains field evidence and reports missing, blank and ambiguous values', async () => {
  const r = await run(page, job)
  assert.equal(r.complete, true)
  assert.deepEqual(r.data.packages, ['Viewport', 'Waypoint', 'Ledger', 'Palette'])
  assert.equal(r.evidence.title.snapshot, r.snapshot)
  assert.equal(r.data.archive, 'archive.html')
  assert.deepEqual(r.evidence.packages.indices, [0, 1, 2, 3])
  const s = new Session('<h1>  Hello   β </h1><p>one</p><p> </p>')
  const m = s.extract({ title: 'h1', empty: 'aside', many: 'p', list: { selector: 'p', all: true } })
  assert.equal(m.data.title, 'Hello β')
  assert.deepEqual({ ...m.errors }, { empty: 'missing', many: 'ambiguous', list: 'incomplete_list' })
  assert.equal(m.complete, false)
  assert.throws(() => s.extract({ x: { selector: 'p', attr: 'value' } }))
  assert.equal(clean(' \n '), '')
})
test('grid layout, centered container and wrapping across viewports', async () => {
  const src = await readFile(page, 'utf8')
  for (const W of [800, 1280, 1440]) {
    const s = new Session(src, 'fixture', W, 900)
    const rect = (selector) => s.frame.elements.get(s.doc.querySelector(selector)).box
    const m = rect('main'),
      card = rect('article'),
      second = rect('article:nth-child(2)')
    assert.equal(m[0], Math.max(0, (W - 1040) / 2))
    assert.equal(card[2], (m[2] - 18) / 2)
    assert.equal(second[0], card[0] + card[2] + 18)
  }
  const s = new Session('<p style="width:50px;line-height:20px">one two three</p>')
  assert.ok(s.frame.elements.get(s.doc.querySelector('p')).box[3] >= 40)
})
test('malformed native records and input limits fail closed', () => {
  assert.equal(
    layout(new Int32Array(24), new Int32Array(0), new Int32Array(4), new Int32Array(0), 500),
    -2,
  )
  assert.equal(
    paint(new Uint32Array(8), new Int32Array(1), new Int32Array(12), new Uint32Array(1), 2, 2, 0, 1),
    -2,
  )
  assert.throws(() => new Session('<div>'.repeat(100)), /complexity/)
  assert.throws(() => new Session('x'.repeat(2100000)), /budget/)
  assert.throws(() => new Session('', '', 99999), /viewport/)
})
test('native scripts stay inert, engine selection never silently changes', async () => {
  const r = await run('examples/dynamic.html', { fields: { name: 'h2' } })
  assert.equal(r.engine, 'vein')
  assert.equal(r.data.name, null)
  assert.ok(r.warnings.includes('scripts inert in vein'))
  await assert.rejects(run('examples/dynamic.html', { waitFor: 'h2' }), /unavailable/)
})
test('WASM agrees on anchor regression', async () => {
  const { instance } = await WebAssembly.instantiate(await readFile('runtime/vein.wasm'), {})
  const e = instance.exports
  e.__wasm_call_ctors?.()
  const a = e.blood_alloc(16, 16),
    b = e.blood_alloc(16, 16)
  new Int32Array(e.memory.buffer, a, 4).set([827, 261, 109, 32])
  new Int32Array(e.memory.buffer, b, 4).set([0, 0, 400, 279])
  assert.equal(e.vein_anchor(a, 4, b, 4, 4, 1), 0)
  assert.deepEqual([...new Int32Array(e.memory.buffer, b, 4)], [536, 297, 400, 279])
})
test('scraping a document above the scene limit does not allocate a scene', async () => {
  const { staticPage } = await import('../lib/session.mjs')
  const html = '<h1>Standards</h1>' + '<section>Entry</section>'.repeat(10000)
  const { result } = staticPage(html, 'fixture', { title: 'h1' })
  assert.equal(result.data.title, 'Standards')
  assert.equal(result.mode, 'source-dom')
  assert.throws(() => new Session(html), /complexity/)
})
