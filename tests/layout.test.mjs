import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { Session } from '../lib/session.mjs'
import { layoutV2, paint } from '../lib/core.mjs'
import { wasmBindings } from '../lib/abi.mjs'
const wasm = wasmBindings(
  readFileSync(existsSync('build/vein.wasm') ? 'build/vein.wasm' : 'runtime/vein.wasm'),
)
const rect = (s, key) => s.frame.elements.get(s.doc.querySelector(key)).box
const scene = (css, w = 500, h = 300) =>
  new Session(
    '<!doctype html><style>body{margin:0}' +
      css +
      '</style><main><div></div><div></div><div></div></main>',
    'fixture',
    w,
    h,
  )
const empty = new Int32Array(0)
function records(n) {
  const d = new Int32Array(32 * n)
  for (let k = 0; k < n; k++)
    d.set(
      [
        k ? k + 1 : n,
        0,
        -1,
        -1,
        16384,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        1,
        3,
        0,
        0,
        20,
        0,
        0,
        0,
        0,
        0,
        0,
        1e9,
        0,
        0,
        100,
        0,
        0,
        -1,
      ],
      32 * k,
    )
  return d
}
function both(d, widths = empty, tracks = empty) {
  const outputs = [layoutV2, wasm.layout_v2].map((fn) => {
    const b = new Int32Array(d.length / 8),
      p = new Int32Array(widths.length * 2)
    const code = fn(d, widths, tracks, b, p, 800)
    return { code, b, p }
  })
  assert.deepEqual(outputs[0], outputs[1])
  return outputs[0]
}
test('intrinsic sizing and nested row alignment match on both ABIs', () => {
  const d = records(2)
  d[33] = 3
  d[49] = 2
  d[51] = 256
  d[42] = d[44] = 4
  const widths = Int32Array.of(2560, 1920)
  for (const [raw, available, expected, lines] of [
    [-20001, 100, 48, 2],
    [-20002, 35, 82, 1],
    [-20003, 60, 60, 2],
    [-20003, 32, 48, 2],
    [-20003, 180, 82, 1],
  ]) {
    d[2] = available
    d[34] = raw
    const { code, b } = both(d, widths)
    assert.equal(code, lines * 20)
    assert.equal(b[6], expected)
  }
  for (const raw of [-10003, -20000, -20004, -2147483648]) {
    d[34] = raw
    assert.equal(both(d, widths).code, -3)
  }
  d[34] = -20001
  d[62] = 4
  assert.equal(both(d, widths).code, -3)
  const rows = records(4)
  for (const i of [0, 32, 64]) {
    rows[i] = 4
    rows[i + 1] = 1
    rows[i + 2] = 100
  }
  rows[3] = 160
  rows[79] = 2
  rows[98] = 100
  rows[99] = 20
  assert.deepEqual([...both(rows).b], [0, 0, 100, 160, 0, 0, 100, 160, 0, 0, 100, 160, 0, 140, 100, 20])
})

test('content widths react to live text and available space', () => {
  const s = new Session(
    '<style>body{margin:0}div{width:fit-content;padding:4px;font-family:monospace}</style><div>word word word word</div>',
  )
  const full = rect(s, 'div')[2]
  assert.ok(full < 300)
  s.resize(92, 300)
  assert.equal(rect(s, 'div')[2], 92)
  s.resize(10, 300)
  const small = rect(s, 'div')[2]
  assert.ok(small > 10 && small < 92)
  s.doc.querySelector('div').textContent = 'x'
  s.resize(92, 300)
  assert.ok(rect(s, 'div')[2] < small)
  assert.deepEqual(s.frame.warnings, [])
  const constrained = new Session(
    '<main style="width:max-content"><div style="width:200px;max-width:80px;margin:0 3px;padding:4px"></div></main>',
  )
  assert.equal(rect(constrained, 'main')[2], 94)
})

test('layout ABI rejects crossing subtrees, aliased, overlapping and invalid records', () => {
  for (const [word, value] of [
    [1, 4],
    [4, -1],
    [15, 4],
    [16, -1],
    [17, 1],
    [19, 65537],
    [20, -1],
    [21, 6],
    [23, 448],
    [24, -1],
    [25, -1],
    [27, 10001],
    [28, -1],
    [29, 1],
    [30, 2147483647],
    [31, 4],
    [32, 1],
  ]) {
    const d = records(3)
    d[word] = value
    assert.ok(both(d).code < 0, 'word ' + word)
  }
  const d = records(4)
  d[32] = 3
  d[64] = 4
  assert.equal(both(d).code, -3)
  d[32] = 2
  d[64] = 3
  d[33] = d[65] = 3
  d[49] = d[81] = 1
  assert.equal(both(d, Int32Array.of(3)).code, -4)
  d[80] = 1
  assert.equal(both(d, Int32Array.of(3, -1)).code, -6)
  for (const fn of [layoutV2, wasm.layout_v2]) {
    assert.throws(() => fn(d, empty, empty, d, empty, 800), /overlapping/)
    assert.throws(() => fn(new Float32Array(32), empty, empty, d, empty, 800), /bad slice/)
    assert.equal(fn(d, empty, empty, empty, empty, 800), -2)
  }
  const deep = records(100)
  for (let i = 0; i < 100; i++) deep[i * 32] = 100
  assert.equal(both(deep).code, -3)
})
test('large flex rows and cumulative word offsets stay bounded on both backends', () => {
  const d = records(8192)
  d[1] = 1
  d[13] = 16384
  d[21] = 2
  for (let i = 32; i < d.length; i += 32) {
    d[i + 2] = 16384
    d[i + 6] = d[i + 8] = 16384
    d[i + 28] = 10000
  }
  const { code, b } = both(d)
  assert.equal(code, 0)
  assert.equal(b[6], 0)
  assert.ok(b[4] < -100000000)
  const words = records(2)
  words[33] = 3
  words[49] = 65536
  words[50] = 1024
  assert.equal(both(words, new Int32Array(65536).fill(16777216)).code, 67108864)
})
test('native and WASM match on weighted tracks, wrapping and raster damage', () => {
  const d = records(4)
  d[1] = 2
  d[14] = 3
  d[13] = 10
  d[33] = 3
  d[49] = 2
  assert.equal(both(d, Int32Array.of(5120, 5120)).code, -7)
  const { b, p } = both(d, Int32Array.of(5120, 5120), Int32Array.of(120, -100, -200))
  assert.deepEqual([b[6], b[10], b[14], p[3]], [120, 220, 440, 20])
  const draws = [paint, wasm.render].map((fn) => {
    const pixels = new Uint32Array(4096),
      state = new Int32Array(13),
      damage = new Uint32Array(4)
    const cmd = Int32Array.of(-2, 4, 30, 30, 7, 0xff0000, 0x0000ff, 160)
    const draw = () => fn(pixels, cmd, state, damage, 64, 64, 0xffffff, 0)
    assert.equal(draw(), 4)
    assert.equal(draw(), 0)
    cmd[0] = 32
    assert.ok(draw() > 0)
    return { pixels, state, damage }
  })
  assert.deepEqual(...draws)
})
test('responsive units, media attributes, calc, constrained content and border boxes', () => {
  const css =
    'html{font-size:20px} main{font-size:1.5rem;width:80vw;padding:1em} div{width:calc(50% - 1rem);height:10vh;padding:5px;max-height:25px} @media screen and (min-width:30em){div+div{box-sizing:border-box;min-width:200px;max-width:120px}}'
  for (const w of [500, 400, 500]) {
    const s = scene(css, w)
    assert.deepEqual(rect(s, 'div'), [30, 30, w * 0.4 - 10, 35])
    assert.deepEqual(rect(s, 'div+div'), w === 500 ? [30, 65, 200, 25] : [30, 65, 150, 35])
    assert.deepEqual(s.frame.warnings, [])
  }
  const s = new Session(
    '<style media="screen and (max-width: 500px)">div{width:10vmin}</style><div></div>',
    '',
    400,
    300,
  )
  assert.equal(rect(s, 'div')[2], 30)
})
test('flex redistribution uses unbounded bases, fractional factors and auto margins', () => {
  const s = scene(
    'main{display:flex;width:300px}div{flex:1 1 0;min-width:0}div{min-width:140px} div+div{min-width:0}',
  )
  assert.deepEqual([rect(s, 'div')[2], rect(s, 'div+div')[2]], [140, 80])
  const t = scene(
    'main{display:flex;width:300px;height:80px}div{flex:.25 1 0;height:10px}div+div+div{margin:auto 0 0 auto}',
  )
  assert.deepEqual(rect(t, 'div+div+div'), [225, 70, 75, 10])
  const u = scene(
    'main{display:flex;width:300px}div{flex:0 1 200px;min-width:0}div+div{flex-basis:100px}div+div+div{min-width:100px}',
  )
  assert.ok(Math.abs(rect(u, 'div')[2] - 133) <= 1)
})
test('rectangular overflow clips backgrounds, glyphs and hit targets without changing layout', () => {
  const s = new Session(
    '<style>body{margin:0}main{overflow:hidden;width:30px;height:12px}button{width:120px;height:30px;background:red;padding:0}</style><main><button popovertarget="m">hidden</button></main><div popover id="m"></div>',
  )
  assert.equal(s.observe().controls[0].actionable, false)
  assert.equal(rect(s, 'button')[2], 120)
  const c = s.frame.canvas.getContext('2d')
  for (const [x, y, green] of [
    [3, 4, 0],
    [31, 4, 255],
    [4, 14, 255],
  ])
    assert.equal(c.getImageData(x, y, 1, 1).data[1], green)
})
test('unpainted frames survive DOM mutations, later actions and independent captures', () => {
  const html = readFileSync('examples/directory.html', 'utf8')
  const s = new Session(html),
    old = s.frame
  const ref = s.observe().controls[0].ref
  s.extract({ title: 'h1' })
  assert.equal(old.rasterized, false)
  s.doc.querySelector('h1').textContent = 'Changed'
  s.act(ref, { selector: '#menu' })
  assert.equal(old.rasterized, false)
  assert.notDeepEqual(s.frame.png(), old.png())
  assert.deepEqual(old.png(), new Session(html).frame.png())
  assert.equal(old.canvas, old.canvas)
})
test('unsupported CSS is reported, repeated variable expansion and tracks are bounded', () => {
  const s = scene(
    'main{display:grid;grid-template-columns:repeat(999999999,1fr);align-items:baseline}div{height:50%;padding:2;order:2;overflow:scroll;transform:scale(2)}',
  )
  for (const feature of [
    'grid-template-columns',
    'align-items',
    'height',
    'padding-left',
    'order',
    'overflow',
    'transform',
  ])
    assert.ok(
      s.frame.warnings.some((w) => w.includes(feature)),
      feature,
    )
  const defs = Array.from(
    { length: 24 },
    (_, i) => '--x' + (i + 1) + ':var(--x' + i + ') var(--x' + i + ')',
  ).join(';')
  assert.throws(() => scene('main{--x0:a;' + defs + '}'), /variable budget/)
})

test('explicit rows, trailing empty tracks, fractional rows and malformed grid ranges agree', () => {
  const d = records(4)
  d[1] = 2
  d[3] = 150
  d[23] = 3 << 11
  d[26] = 5
  const tracks = Int32Array.of(-100, 20, -100, -200)
  const { code, b } = both(d, empty, tracks)
  assert.equal(code, 150)
  assert.deepEqual([...b.slice(4)], [0, 0, 800, 20, 0, 25, 800, 40, 0, 70, 800, 80])
  assert.equal(both(d, empty, tracks.subarray(0, 3)).code, -7)
  d[23] = 129 << 11
  assert.equal(both(d, empty, new Int32Array(130)).code, -7)
  d[1] = 0
  d[23] = 1 << 11
  assert.equal(both(d, empty, tracks).code, -7)
  const s = scene(
    'main{display:grid;grid-template-columns:50px repeat(2,1fr);grid-template-rows:2rem repeat(2,20px);gap:6px}',
  )
  assert.deepEqual(rect(s, 'main'), [0, 0, 500, 84])
  assert.deepEqual(rect(s, 'div+div'), [56, 0, 219, 32])
  assert.deepEqual(s.frame.warnings, [])
  assert.deepEqual(
    rect(new Session('<main style="display:grid;grid-template-rows:20px 30px;gap:4px"></main>'), 'main'),
    [8, 8, 1264, 54],
  )
  for (const rows of ['repeat(200,1fr)', '10px repeat(0,1fr)', '2fr 1fr', 'repeat(2,repeat(2,1fr))']) {
    const bad = scene('main{display:grid;grid-template-rows:' + rows + '}')
    assert.ok(bad.frame.warnings.includes('unsupported grid-template-rows'), rows)
  }
})
test('reverse flex preserves DOM order and visible hits for asymmetric margins', () => {
  const s = new Session(
    '<style>body{margin:0;display:flex;flex-flow:row-reverse wrap-reverse;width:220px;height:100px;gap:10px;align-items:flex-start}a{width:90px;height:20px;margin:2px 5px 3px 0}</style><a href="/a">A</a><a href="/b">B</a><a href="/c">C</a>',
  )
  const controls = s.observe().controls
  assert.deepEqual(
    controls.map((c) => c.name),
    ['A', 'B', 'C'],
  )
  assert.deepEqual(
    controls.map((c) => c.box),
    [
      [125, 77, 90, 20],
      [20, 77, 90, 20],
      [125, 22, 90, 20],
    ],
  )
  assert.ok(s.frame.front(s.doc.querySelector('a')))
})

test('column main-axis sizing, auto margins and cross alignment share the native and WASM ABI', () => {
  const d = records(4)
  d[3] = 150
  d[23] = 1 << 21
  d[26] = 6
  d[15] = 1
  for (let i = 32; i < d.length; i += 32) {
    d[i + 2] = 100
    d[i + 3] = 30
    d[i + 27] = 100
    d[i + 31] = -1
  }
  d[57] = 38
  const { code, b } = both(d)
  assert.equal(code, 150)
  assert.deepEqual([...b.slice(4)], [350, 0, 100, 38, 350, 44, 100, 50, 350, 100, 100, 50])
  d[23] |= 1 << 19
  assert.equal(both(d).b[5], 112)
  d[23] |= 4
  assert.equal(both(d).code, -5)
  const s = scene(
    'main{display:flex;flex-flow:column-reverse;height:180px;align-items:center;gap:5px}div{width:80px;height:30px}div+div+div{margin-bottom:auto;align-self:flex-end}',
  )
  assert.deepEqual(rect(s, 'div+div+div'), [420, 0, 80, 30])
  assert.deepEqual(s.frame.warnings, [])
  assert.ok(
    scene('main{display:flex;flex-flow:column wrap}').frame.warnings.includes(
      'unsupported column wrapping',
    ),
  )
})

test('forced WASM paints preserve caller buffers on errors and retain spare capacity', () => {
  const pixels = new Uint32Array(32 * 32).fill(123)
  const bad = Int32Array.of(0, 0, 10, 10, 0, 0, 0, 256)
  const state = new Int32Array(13).fill(222),
    damage = Uint32Array.of(9)
  assert.equal(wasm.render(pixels, bad, state, damage, 32, 32, 0, 1), -4)
  assert.ok(pixels.every((x) => x === 123))
  assert.ok(state.every((x) => x === 222))
  assert.equal(damage[0], 9)
  const extra = new Uint32Array(32 * 32 + 1).fill(321)
  bad[7] = 255
  assert.equal(wasm.render(extra, bad, state, damage, 32, 32, 0xffffff, 1), 1)
  assert.equal(extra.at(-1), 321)
  assert.equal(extra[0], 0xff000000)
  assert.equal(extra.at(-2), 0xffffffff)
})

test('grid column placement is bounded by the direct parent on both ABIs', () => {
  const d = records(4)
  d[1] = 2
  d[14] = 3
  d[13] = 5
  d[26] = 4
  d[2] = 120
  d[55] = d[87] = 1 << 22
  d[61] = 5
  d[93] = 7
  d[35] = d[67] = d[99] = 10
  const tracks = Int32Array.of(20, -100, -200, 2, 2, 0, 2)
  assert.deepEqual(
    [...both(d, empty, tracks).b.slice(4)],
    [25, 0, 95, 10, 0, 14, 55, 10, 60, 14, 60, 10],
  )
  for (const pair of [
    [-1, 1],
    [3, 2],
    [0, 4],
    [1, 0],
    [0, -1],
    [1, 2147483647],
    [2147483647, 1],
  ]) {
    const bad = tracks.slice()
    bad.set(pair, 3)
    assert.equal(both(d, empty, bad).code, -7)
  }
  for (const offset of [0, 1, 8]) {
    const bad = d.slice()
    bad[61] = offset
    assert.equal(both(bad, empty, tracks).code, -7)
  }
  d[1] = 0
  assert.equal(both(d, empty, tracks).code, -7)
  d[1] = 2
  d[23] = 1 << 22
  assert.equal(both(d, empty, tracks).code, -7)
})

test('nested grids keep independent placement, hit bounds and paint inside spanned tracks', () => {
  const s = new Session(`<style>
    body{margin:0}main{display:grid;width:340px;grid-template-columns:repeat(3,1fr);gap:20px}
    section{grid-column:2/-1;display:grid;grid-template-columns:50px 1fr;gap:10px;grid-template-rows:30px 20px}
    a{grid-column:1/-1;background:blue}
    div{grid-column:2;background:red}
    </style><main><section><a href="/">Next</a><div></div></section></main>`)
  assert.deepEqual(s.frame.warnings, [])
  assert.deepEqual(rect(s, 'section'), [120, 0, 220, 60])
  assert.deepEqual(rect(s, 'a'), [120, 0, 220, 30])
  assert.deepEqual(rect(s, 'div'), [180, 40, 160, 20])
  assert.equal(s.frame.front(s.doc.querySelector('a')), true)
  assert.equal(s.frame.rasterized, false)
  const pixel = (x, y) => [...s.frame.canvas.getContext('2d').getImageData(x, y, 1, 1).data]
  assert.deepEqual(pixel(175, 25), [0, 0, 255, 255])
  assert.deepEqual(pixel(175, 50), [255, 255, 255, 255])
  assert.deepEqual(pixel(181, 50), [255, 0, 0, 255])
})
test('unsupported grid lines fall back to one automatic cell with a warning', () => {
  for (const value of [
    'span 0',
    'span 129',
    'span 3',
    'name',
    '0',
    '1/4',
    'auto/1',
    'span 2/2',
    '3/-1',
    '1/2/3',
  ]) {
    const s = scene(
      'main{display:grid;grid-template-columns:1fr 1fr}div{height:20px;grid-column:' + value + '}',
    )
    assert.ok(s.frame.warnings.includes('unsupported grid column placement'), value)
    assert.deepEqual(rect(s, 'div+div'), [250, 0, 250, 20])
  }
  assert.ok(
    scene('main{display:grid}div{grid-row-start:2}').frame.warnings.includes(
      'unsupported grid row placement',
    ),
  )
})

test('implicit grid tracks validate their lengths and carry pixel fractions on both backends', () => {
  const d = records(5)
  d[1] = 2
  d[2] = 101
  d[3] = 103
  d[14] = 2
  d[15] = 3
  d[23] = 2 << 23
  const tracks = Int32Array.of(25000, 25000, 25000, 25000)
  assert.deepEqual(
    [...both(d, empty, tracks).b.slice(4)],
    [0, 0, 51, 52, 51, 0, 50, 52, 0, 52, 51, 51, 51, 52, 50, 51],
  )
  for (const bad of [16385, 16386, 19999, 30001, 2147483647, -2147483648]) {
    const copy = tracks.slice()
    copy[0] = bad
    assert.equal(both(d, empty, copy).code, -7)
  }
  assert.equal(both(d, empty, tracks.subarray(0, 3)).code, -7)
  d[23] = 129 << 23
  assert.equal(both(d, empty, new Int32Array(131)).code, -7)
  d[23] = 2 << 23
  d[3] = -1
  assert.equal(both(d, empty, tracks).code, -7)
  d[1] = 1
  assert.equal(both(d, empty, tracks).code, -7)
})

test('implicit rows repeat only for occupied rows and unsupported patterns warn', () => {
  const s = scene('main{display:grid;grid-template-rows:15px;grid-auto-rows:1rem 30px;gap:4px}')
  assert.deepEqual(rect(s, 'main'), [0, 0, 500, 69])
  assert.deepEqual(rect(s, 'div+div+div'), [0, 39, 500, 30])
  assert.deepEqual(s.frame.warnings, [])
  for (const v of ['1fr', '99%', 'repeat(3,12px)', 'auto 99999px', '10px '.repeat(129)]) {
    const bad = scene('main{display:grid;grid-auto-rows:' + v + '}')
    assert.ok(bad.frame.warnings.includes('unsupported grid-auto-rows'), v)
  }
  assert.deepEqual(
    rect(new Session('<main style="display:grid;grid-auto-rows:20px"></main>'), 'main'),
    [8, 8, 1264, 0],
  )
})
