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
