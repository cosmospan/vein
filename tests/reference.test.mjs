import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { run, openSession } from '../lib/run.mjs'
const refs = process.env.VEIN_REFERENCE === '1'
const { chromium, firefox } = refs ? await import('playwright') : {}
for (const [name, driver] of [
  ['chromium', chromium],
  ['firefox', firefox],
]) {
  test('compare delayed content with ' + name, { skip: !refs }, async () => {
    const path = 'examples/dynamic.html'
    const native = await run(path, { fields: { heading: 'h1', name: 'h2' } })
    assert.equal(native.engine, 'vein')
    assert.equal(native.data.name, null)
    assert.ok(native.warnings.includes('scripts inert in vein'))
    const browser = await driver.launch()
    try {
      const page = await browser.newPage()
      await page.setContent(await readFile(path, 'utf8'))
      assert.equal(await page.locator('h1').textContent(), native.data.heading)
      await page.locator('#list h2').nth(1).waitFor({ timeout: 5000 })
      assert.deepEqual(await page.locator('#list h2').allTextContents(), ['Signal', 'Pulse'])
    } finally {
      await browser.close()
    }
  })
  test('compare menu and registry geometry with ' + name, { skip: !refs }, async () => {
    const b = await driver.launch()
    try {
      const p = await b.newPage({ viewport: { width: 1280, height: 800 } })
      for (const file of ['overlay', 'directory']) {
        const path = 'examples/' + file + '.html'
        const s = await openSession(path)
        await p.setContent(await readFile(path, 'utf8'))
        if (file === 'directory') {
          s.act(s.observe().controls[0].ref, { selector: '#menu', below: true, gap: 8 })
          await p.locator('button').click()
        }
        const selectors =
          file === 'overlay'
            ? ['button', '#panel']
            : ['header', 'h1', 'button', '.grid', 'article', '#menu']
        for (const selector of selectors) {
          const actual = s.frame.elements.get(s.doc.querySelector(selector)).box
          const box = await p.locator(selector).first().boundingBox()
          const expected = [box.x, box.y, box.width, box.height]
          assert.ok(
            expected.every((v, i) => Math.abs(v - actual[i]) <= 1),
            selector + ' expected ' + expected + ' got ' + actual,
          )
        }
      }
    } finally {
      await b.close()
    }
  })
}
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
for (const [name, driver] of [
  ['chromium', chromium],
  ['firefox', firefox],
]) {
  test('offline Blood WASM interactive preview in ' + name, { skip: !refs }, async () => {
    const b = await driver.launch()
    try {
      const p = await b.newPage({ viewport: { width: 1360, height: 1000 }, offline: true })
      const errors = []
      p.on('pageerror', (error) => errors.push(error.message))
      p.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text())
      })
      await p.goto(pathToFileURL(resolve('build/demo.html')).href)
      await p.waitForFunction(
        () => document.querySelector('#result').textContent !== 'Loading engine…',
        null,
        { timeout: 5000 },
      )
      assert.deepEqual(errors, [])
      assert.equal(await p.locator('#button').textContent(), '1004, 172')
      const c = await p.locator('canvas').boundingBox()
      await p.mouse.click(c.x + (c.width * 1082) / 1280, c.y + (c.height * 194) / 800)
      assert.equal(await p.locator('#menu').textContent(), '896, 224')
      assert.match(await p.locator('#result').textContent(), /Verified/)
      assert.equal(await p.locator('#values div').count(), 4)
      await p.screenshot({ path: 'build/' + name + '-preview.png' })
      await p.selectOption('#width', '900')
      assert.match(await p.locator('#result').textContent(), /Verified/)
      assert.equal(await p.locator('#menu').textContent(), '636, 224')
      await p.click('#regression')
      assert.equal(await p.textContent('#menu'), '0, 0')
      assert.equal(await p.textContent('#command'), 'node examples/replay.mjs "#width=900&menu=origin"')
      assert.equal(
        await p.textContent('#link'),
        'https://vein.cosmospan.com/playground/#width=900&menu=origin',
      )
      assert.match(await p.locator('#result').textContent(), /Rejected/)
      await p.click('#toggle')
      assert.equal(await p.locator('#menu').textContent(), 'Closed')
      await p.setViewportSize({ width: 390, height: 844 })
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.deepEqual(errors, [])
    } finally {
      await b.close()
    }
  })
}

import { Session } from '../lib/session.mjs'
// Cross final-height propagation with distinct outer formatting contexts.
// All dimensions are explicit, so neither host font metrics nor text affect
// these comparisons. Each case also runs at narrow and wide viewports.
function* additionalLayouts() {
  const nested = '<section><div></div><div></div></section><article></article>'
  for (const context of [
    'flex',
    'flex;flex-direction:column',
    'grid;grid-template-columns:1fr 1fr',
    'flex;flex-wrap:wrap',
  ]) {
    for (const align of ['flex-start', 'center', 'flex-end', 'stretch']) {
      for (const spacing of ['', 'padding:6px 10px;gap:8px;']) {
        const column = context.includes('column')
        yield [
          'main{display:' +
            context +
            ';height:144px;' +
            spacing +
            '}' +
            'section{display:flex;align-items:' +
            align +
            ';flex:1;' +
            spacing +
            '}' +
            'article{width:70px;height:32px}div{flex:1;height:auto;min-height:14px}div+div{height:24px;margin:4px 0}' +
            (column ? 'section{min-height:0}' : ''),
          nested,
        ]
      }
    }
  }
  for (const keyword of ['min-content', 'max-content', 'fit-content']) {
    for (const parent of ['block', 'flex', 'grid;grid-template-columns:1fr']) {
      for (const constraints of ['', 'max-width:120px;margin-left:auto;']) {
        yield [
          'main{display:' +
            parent +
            ';padding:4px}section{width:' +
            keyword +
            ';padding:8px;' +
            constraints +
            '}' +
            'div{width:164px;height:18px}div+div{width:76px;height:24px}',
          '<section><div></div><div></div></section>',
        ]
      }
    }
  }
  for (const direction of ['row', 'row-reverse']) {
    for (const wrap of ['wrap', 'wrap-reverse']) {
      for (const distribution of [
        'flex-start',
        'center',
        'flex-end',
        'space-between',
        'space-around',
        'space-evenly',
      ]) {
        yield [
          'main{display:flex;flex-flow:' +
            direction +
            ' ' +
            wrap +
            ';width:340px;height:170px;gap:8px;align-content:' +
            distribution +
            '}' +
            'div{width:142px;height:18px}div+div{height:26px;align-self:center}',
          '<div></div>'.repeat(4),
        ]
      }
    }
  }
  for (const align of ['flex-start', 'center', 'flex-end', 'stretch']) {
    for (const auto of ['auto 0 0', 'auto 0']) {
      yield [
        'main{display:flex;height:160px}section{display:flex;align-items:' +
          align +
          ';width:180px}div{height:18px;width:40px;margin:' +
          auto +
          '}article{width:40px;height:40px}',
        nested,
      ]
    }
  }
}

for (const [name, driver] of [
  ['chromium', chromium],
  ['firefox', firefox],
]) {
  test('responsive layout differential in ' + name, { skip: !refs }, async () => {
    const browser = await driver.launch()
    try {
      const page = await browser.newPage()
      for (const width of [360, 800]) {
        await page.setViewportSize({ width, height: 480 })
        const original = [
          'main{display:grid;grid-template-columns:25% 1fr;grid-auto-rows:2rem 48px;gap:4px;padding:10px}div{height:auto}',
          'main{display:grid;grid-template-columns:repeat(4,25%);width:333px;grid-template-rows:auto;height:60px}div{height:auto}',
          'main{display:grid;grid-template-rows:15px;grid-auto-rows:25% 1fr;gap:3px;height:200px;padding:5px;box-sizing:border-box}div{height:auto}',
          'main{display:grid;grid-template-rows:auto 40px;grid-auto-rows:auto 10px;gap:4px;height:180px}div{height:auto;min-height:10px}div+div+div{min-height:20px}',
          'main{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:25% auto;grid-auto-rows:1fr;height:215px;gap:5px}div{height:auto;grid-column:1 / -1}div+div{min-height:12px}',

          'main{display:grid;grid-template-columns:3rem 1fr 2fr;gap:6px 10px}div{grid-column:span 2}div+div+div{grid-column:auto}div+div+div+div{grid-column:1 / -1}',
          'main{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}div{grid-column:2 / span 2}div+div{grid-column:auto}div+div+div{grid-column:span 2 / -1}div+div+div+div{grid-column:1}',
          'main{display:grid;grid-template-columns:repeat(4,40px);justify-content:space-between;column-gap:4px}div{grid-column:span 2}div+div+div{grid-column:-4 / -1;width:50%;justify-self:end}',
          'main{display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:40px 50px;--area:1 / -1}div{grid-column:var(--area);height:auto}div+div{grid-column-end:span 2}div+div+div{grid-column:auto}div+div+div+div{grid-column-end:3;height:10px}',
          'main{display:grid;grid-template-columns:0.25fr 0.25fr;justify-content:center;gap:10px}div{grid-column:1/-1}div+div{grid-column:auto}',

          'main{display:flex;flex-flow:row-reverse wrap-reverse;width:330px;height:160px;gap:5px 10px;align-items:flex-start}div{width:145px;margin:3px 5px 1px 0}div+div{align-self:flex-end}',
          'main{display:flex;flex-direction:row-reverse;justify-content:flex-end;padding:4px 12px;gap:7px}div{width:42px}div+div+div+div{margin-right:auto}',
          'main{display:grid;height:180px;grid-template-columns:1fr 2fr;grid-template-rows:40px repeat(2,1fr);gap:8px;place-items:center}div{width:50px}div+div{height:auto;place-self:stretch end}',
          'main{display:grid;grid-template-columns:40px repeat(2,1fr);grid-template-rows:2rem;gap:6px;height:100px}div{height:auto}',
          'main{display:grid;grid-template-columns:1fr 2fr;grid-template-rows:20px 30px 20px;align-content:space-between;gap:4px;height:140px}',
          'main{display:flex;flex-direction:column;align-items:center;height:210px;padding:4px 6px;gap:10px}div{width:80px;flex:1 1 20px;max-height:30px}div+div{max-height:none;align-self:end}',
          'main{display:flex;flex-flow:column-reverse;height:240px;justify-content:space-between;gap:6px}div{width:40px;margin:5px 2px}div+div{align-self:center}',
          'main{display:flex;flex-direction:column;height:200px;gap:5px}div{width:40px}div+div+div+div{margin:auto 0 0 auto}',
          'main{display:flex;flex-direction:column;height:90px;gap:2px}div{height:50px;min-height:0}div+div{height:30px}',
          'main{width:80vw;padding:1rem}div{height:10vh;width:calc(50% - 1em);padding:6px;max-height:40px} @media screen and (max-width:30em){div{box-sizing:border-box;width:90%}}',
          'main{display:flex;gap:6px;height:80px;align-items:center}div{flex:1 1 0;max-width:80px}div+div{max-width:none;flex-grow:2}div+div+div{align-self:flex-end;margin-left:auto}',
          'main{display:flex;flex-wrap:wrap;height:160px;gap:10px 8px;align-items:center}div{flex:0 0 160px}div+div{margin-left:auto}div+div+div{margin-top:auto}',
          'main{display:flex;flex-wrap:wrap;align-content:space-around;height:140px;gap:6px}div{width:150px;flex-shrink:0}',
          'main{display:grid;grid-template-columns:repeat(2,1fr);justify-items:center}div{width:50px}div+div{justify-self:end}',
          'main{display:grid;grid-template-columns:60px 1fr 2fr;gap:8px 12px;height:110px;align-items:end}div+div{align-self:center}',
          'main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}div{height:auto;min-height:20px}',
        ]
        const fixtures = [
          ...original.map((css) => [css, '<div></div>'.repeat(4)]),
          ...additionalLayouts(),
        ]
        assert.ok(new Set(fixtures.map(([css]) => css)).size >= 100)
        const failures = []
        for (const [css, body] of fixtures) {
          const html =
            '<!doctype html><style>body{margin:0}div{height:20px;min-width:0}' +
            css +
            '</style><main>' +
            body +
            '</main>'
          const s = new Session(html, 'fixture', width, 480)
          await page.setContent(html)
          const expected = await page.locator('main,div,article,section').evaluateAll((els) =>
            els.map((el) => {
              const { x, y, width, height } = el.getBoundingClientRect()
              return [x, y, width, height]
            }),
          )
          const actual = [...s.doc.querySelectorAll('main,div,article,section')].map(
            (el) => s.frame.elements.get(el).box,
          )
          assert.deepEqual(s.frame.warnings, [], css + ' / ' + s.frame.warnings.join(', '))
          assert.equal(actual.length, expected.length)
          for (const [i, box] of expected.entries())
            if (!box.every((v, k) => Math.abs(v - actual[i][k]) <= 1)) {
              failures.push([width, css, i, box, actual[i]].join(' / '))
              break
            }
        }
        assert.equal(failures.length, 0, failures.join('\n'))
      }
    } finally {
      await browser.close()
    }
  })
}

test(
  'CLI text placement and ink coverage match Chromium across heading and body styles',
  { skip: !refs || process.platform !== 'linux' },
  async () => {
    const { mkdtemp, writeFile, rm } = await import('node:fs/promises')
    const { execFileSync } = await import('node:child_process')
    const { loadImage, createCanvas } = await import('@napi-rs/canvas')
    const dir = await mkdtemp('build/text-')
    const b = await chromium.launch()
    try {
      const page = await b.newPage({ viewport: { width: 640, height: 240 } })
      const html =
        '<!doctype html><h1>Morning dispatch</h1><p>Read more about the new timetable.</p><div style="font-family:Arial;font-size:20px;line-height:31px;color:#a00">Next service</div>'
      await page.setContent(html)
      await writeFile(dir + '/input.html', html)
      const metrics = async (png) => {
        const ctx = createCanvas(640, 240).getContext('2d')
        ctx.drawImage(await loadImage(png), 0, 0)
        const data = ctx.getImageData(0, 0, 640, 240).data
        const bands = []
        for (let y = 0; y < 240; y++) {
          let ink = 0
          for (let x = 0; x < 640; x++) if (data[(640 * y + x) * 4 + 1] < 240) ink++
          if (!ink) continue
          if (!bands.length || bands.at(-1).bottom < y - 1) bands.push({ top: y, ink: 0 })
          bands.at(-1).bottom = y
          bands.at(-1).ink += ink
        }
        return bands
      }
      const expected = await metrics(await page.screenshot())
      assert.equal(expected.length, 3)
      for (const backend of ['wasm', 'native']) {
        const out = dir + '/' + backend + '.png'
        execFileSync(
          process.execPath,
          [
            'cli.mjs',
            'screenshot',
            dir + '/input.html',
            '--width',
            '640',
            '--height',
            '240',
            '--out',
            out,
          ],
          { env: { ...process.env, VEIN_BACKEND: backend, VEIN_TEXT_RENDERER: 'system' } },
        )
        const actual = await metrics(await readFile(out))
        assert.equal(actual.length, expected.length)
        for (const [i, row] of actual.entries()) {
          assert.ok(
            Math.abs(row.top - expected[i].top) <= 1 && Math.abs(row.bottom - expected[i].bottom) <= 1,
            JSON.stringify({ row, expected: expected[i] }),
          )
          assert.ok(Math.abs(row.ink / expected[i].ink - 1) < 0.1)
        }
      }
    } finally {
      await b.close()
      await rm(dir, { recursive: true, force: true })
    }
  },
)
