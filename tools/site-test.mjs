import assert from 'node:assert/strict'
import { chromium, firefox } from 'playwright'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve } from 'node:path'
const root = resolve('edge/build')
const live = process.env.VEIN_LIVE
const server = createServer((req, res) => {
  let path = new URL(req.url, 'http://localhost').pathname
  if (path.endsWith('/')) path += 'index.html'
  const name = resolve(root, '.' + path)
  try {
    if (!name.startsWith(root + '/')) throw Error('bad path')
    const data = readFileSync(name)
    res.setHeader(
      'Content-Type',
      {
        '.html': 'text/html;charset=utf-8',
        '.css': 'text/css',
        '.js': 'text/javascript',
        '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2',
        '.png': 'image/png',
        '.json': 'application/json',
      }[extname(name)] ?? 'text/plain',
    )
    res.end(data)
  } catch {
    res.writeHead(404)
    res.end()
  }
})
if (!live) await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = live || 'http://127.0.0.1:' + server.address().port
try {
  for (const driver of process.env.CI ? [chromium] : [chromium, firefox]) {
    const b = await driver.launch()
    try {
      const p = await b.newPage({ viewport: { width: 1440, height: 920 }, reducedMotion: 'reduce' })
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.on('response', (r) => {
        if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
      })
      await p.goto(base + '/', { waitUntil: 'load' })
      await p.evaluate(() => document.fonts.ready)
      assert.match(await p.locator('h1').innerText(), /agents & humans/)
      const version = await p.evaluate(() => fetch('/version.json').then((r) => r.json()))
      assert.equal(version.version, readFileSync('VERSION', 'utf8').trim())
      assert.equal(await p.locator('#motion').getAttribute('aria-label'), 'Play animation')
      const frame = () => p.locator('#flow').evaluate((c) => c.toDataURL().slice(0, 25000))
      const a = await frame()
      await p.waitForTimeout(180)
      assert.equal(a, await frame())
      await p.click('#motion')
      await p.waitForTimeout(290)
      assert.notEqual(a, await frame())
      await p.click('#motion')
      for (const width of [320, 390, 768, 835, 1024, 1440]) {
        await p.setViewportSize({ width, height: 920 })
        assert.ok(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          'overflow ' + width,
        )
        assert.ok(
          await p.evaluate(() =>
            [...document.querySelectorAll('a[href^="#"]')].every(
              (a) => !!document.querySelector(a.hash),
            ),
          ),
        )
      }
      for (const [mode, key] of [
        ['crawl', 'duplicate'],
        ['extract', 'Viewport'],
        ['act', 'verified'],
      ]) {
        await p.click('[data-example="' + mode + '"]')
        assert.ok((await p.textContent('#output')).includes(key))
      }
      await p.click('#example .copy')
      await p
        .locator('#example .copy')
        .filter({ hasText: /Copied|Selected/ })
        .waitFor({ timeout: 3500 })
      assert.match(await p.textContent('#example .copy'), /Copied|Selected/)
      await p.click('.actions a[href="#docs"]')
      await p.waitForURL('**/#docs')
      for (const [guide, part] of [
        ['node', 'index.mjs'],
        ['mcp', 'cli.mjs mcp'],
        ['release', 'build:core'],
        ['shell', 'doctor'],
      ]) {
        await p.click('[data-guide="' + guide + '"]')
        assert.ok((await p.textContent('#install .command')).includes(part))
      }
      assert.match(await p.textContent('#install .command'), /--branch development\/rendering/)
      assert.equal(
        await p.getAttribute('a.repo', 'href'),
        'https://github.com/cosmospan/vein/tree/development/rendering',
      )
      await p.click('#measurement summary')
      const data = await p.locator('#measurement a').evaluate((a) => fetch(a.href).then((r) => r.json()))
      const description = (await p.textContent('#measurement')).replaceAll(',', '')
      for (const engine of ['base', 'wasm']) {
        const row = data.summary.find((s) => s.engine === engine)
        assert.equal(row.completed, 4)
        for (const value of [
          row.cliMs.toFixed(),
          row.cliPeakMiB.toFixed(1),
          row.pagesPerSecond.toFixed(),
        ])
          assert.ok(description.includes(value), value)
      }
      await p.click('.primary')
      await p.waitForURL('**/playground/')
      await p.click('#toggle')
      await p.locator('#result').filter({ hasText: 'Verified' }).waitFor({ timeout: 6000 })
      await p.selectOption('#width', '900')
      assert.equal(await p.textContent('#menu'), '636, 224')
      const original = await p.textContent('#source')
      assert.equal(await p.textContent('#columns'), '2 columns')
      assert.equal(await p.textContent('#card'), '441 px')
      await p.check('#feature')
      assert.equal(await p.textContent('#columns'), '3 columns')
      assert.equal(await p.textContent('#card'), '900 px')
      assert.match(await p.textContent('#source'), /grid-column: 1 \/ -1/)
      assert.equal(await p.textContent('#warnings'), 'No layout warnings')
      await p.selectOption('#width', '390')
      assert.equal(await p.textContent('#columns'), '1 column')
      assert.equal(await p.textContent('#card'), '358 px')
      assert.match(await p.textContent('#result'), /Verified/)
      assert.equal(await p.textContent('#warnings'), 'No layout warnings')
      const menu = await p.textContent('#menu')
      await p.check('#stack')
      assert.match(await p.textContent('#source'), /flex-direction: column/)
      assert.ok(+(await p.textContent('#menu')).split(',')[1] > +menu.split(',')[1])
      assert.match(await p.textContent('#result'), /Verified/)
      assert.equal(await p.textContent('#warnings'), 'No layout warnings')
      await p.click('summary')
      await p.click('#copy')
      await p
        .locator('#copy')
        .filter({ hasText: /Copied|Selected/ })
        .waitFor({ timeout: 3500 })
      await p.uncheck('#feature')
      assert.match(await p.textContent('#source'), /flex-direction: column/)
      await p.uncheck('#stack')
      assert.equal(await p.textContent('#source'), original)
      assert.equal(await p.textContent('#menu'), menu)
      const download = p.waitForEvent('download')
      await p.click('#save')
      assert.equal((await download).suggestedFilename(), 'vein-390.png')
      await p.click('#regression')
      assert.match(await p.textContent('#result'), /Rejected/)
      await p.click('header a')
      await p.locator('#flow').waitFor()
      await p.emulateMedia({ reducedMotion: 'no-preference' })
      await p.locator('#motion[aria-label="Pause animation"]').waitFor()
      const playing = await frame()
      await p.waitForTimeout(350)
      assert.notEqual(playing, await frame())
      await p.screenshot({ path: 'build/' + driver.name() + '-home.png' })
      await p.emulateMedia({ reducedMotion: 'reduce' })
      await p.locator('#motion[aria-label="Play animation"]').waitFor()
      assert.deepEqual(errors, [])
      console.log(
        driver.name(),
        base,
        'passed animation, reduced motion, six viewports, controls, navigation and WASM playground',
      )
    } finally {
      await b.close()
    }
  }
} finally {
  server.close()
}
