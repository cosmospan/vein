import assert from 'node:assert/strict'
import { chromium, firefox } from 'playwright'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { extname, resolve } from 'node:path'
async function checkGuide(p) {
  await p.click('#nav a[href="/docs/"]')
  await p.waitForURL('**/docs/')
  await p.evaluate(() => document.fonts.ready)
  assert.equal(await p.title(), 'Developer guide · Vein')
  assert.equal(await p.locator('#flow').count(), 0)
  assert.equal(await p.locator('#quickstart img').evaluate((img) => img.naturalWidth), 1920)
  const read = (file) => readFileSync(file, 'utf8')
  const blocks = (text) => [...text.matchAll(/~~~(?:sh|json)\n([\s\S]*?)\n~~~/g)].map((m) => m[1])
  const examples = [
    blocks(read('README.md').split('## Verify your first click')[1])[0],
    ...blocks(read('docs/guide.md')),
  ]
  assert.deepEqual(await p.locator('.manual .command').allTextContents(), examples)
  assert.equal(await p.locator('button.copy').count(), examples.length)
  assert.ok(
    await p.evaluate(() =>
      [...document.querySelectorAll('a[href^="#"]')].every((a) =>
        document.getElementById(a.hash.slice(1)),
      ),
    ),
  )
  await p.click('#quickstart .copy')
  await p
    .locator('#quickstart .copy')
    .filter({ hasText: /Copied|Selected/ })
    .waitFor({ timeout: 3500 })
  await p.keyboard.press('Control+k')
  await p.fill('#query', 'no-such-section')
  assert.match(await p.textContent('#matches'), /No matches/)
  await p.press('#query', 'Escape')
  assert.equal(await p.isVisible('#palette'), false)
  await p.keyboard.press('Control+k')
  await p.fill('#query', 'stale_ref')
  assert.equal(await p.locator('#matches mark').first().textContent(), 'stale_ref')
  await p.press('#query', 'Enter')
  await p.waitForURL('**/docs/#backends-and-troubleshooting')
  const current = (id) =>
    p
      .locator('.sections [aria-current="location"][href="#' + id + '"]')
      .waitFor({ state: 'attached', timeout: 4000 })
  await current('backends-and-troubleshooting')
  await p.click('.sections a[href="#node-api"]')
  await current('node-api')
  for (const width of [320, 390, 768, 900, 1024, 1440]) {
    await p.setViewportSize({ width, height: 840 })
    if (width === 390) {
      await p.click('.contents summary')
      await p.click('.sections a[href="#mcp"]')
      await current('mcp')
      assert.equal(await p.locator('.contents').evaluate((el) => el.open), false)
      assert.ok(
        await p.evaluate(
          () =>
            document.querySelector('#mcp h2').getBoundingClientRect().top >
            document.querySelector('.contents').getBoundingClientRect().bottom,
        ),
      )
      // The summary is already sticky and visible. Locator.click() would
      // scroll it into the center before the pointer event in Chromium.
      const bar = await p.locator('.contents summary').boundingBox()
      await p.mouse.click(bar.x + bar.width / 2, bar.y + bar.height / 2)
      assert.equal(await p.locator('.contents').evaluate((el) => el.open), true)
      await p.keyboard.press('Escape')
      assert.equal(await p.locator('.contents').evaluate((el) => el.open), false)
    }
    if (width >= 390)
      await p.waitForFunction(
        () => {
          const top = document.querySelector('#mcp').getBoundingClientRect().top
          return (
            Math.abs(top - parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)) <= 1
          )
        },
        null,
        { timeout: 4000 },
      )
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'guide overflow ' + width,
    )
  }
  await p.reload()
  await current('mcp')
  // A reader who has scrolled past the linked heading should stay free to read.
  await p.evaluate(() =>
    document.querySelector('#crawl-and-resume').scrollIntoView({ behavior: 'instant' }),
  )
  await current('crawl-and-resume')
  await p.setViewportSize({ width: 1420, height: 840 })
  await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  assert.ok(await p.evaluate(() => document.querySelector('#mcp').getBoundingClientRect().top < 0))
  const example = p.locator('#playground-replay a[href*="menu=open"]')
  assert.equal(await example.getAttribute('href'), '/playground/#width=390&stack=1&feature=1&menu=open')
  await example.click()
  await p.locator('#result[data-status="Checked"]').waitFor({ timeout: 5000 })
  assert.equal(await p.textContent('#menu'), '110, 187')
  await p.evaluate(() => {
    location.hash = 'width=390&width=900'
  })
  await p
    .locator('#notice')
    .filter({ hasText: /Invalid/ })
    .waitFor({ timeout: 3500 })
  assert.equal(await p.inputValue('#width'), '1280')
  assert.equal(await p.textContent('#command'), 'node examples/replay.mjs "#width=1280"')
  await p.click('header .brand')
  await p.waitForURL((url) => url.pathname === '/')
}

const root = resolve('edge/build')
const live = process.env.VEIN_LIVE
if (!live) {
  const inspector = readFileSync(resolve(root, 'inspect.js'), 'utf8')
  const playground = readFileSync(resolve(root, 'playground/index.html'), 'utf8')
  for (const file of ['LICENSE', 'NOTICE']) {
    const content = readFileSync(file, 'utf8')
    assert.equal(readFileSync(resolve(root, file + '.txt'), 'utf8'), content)
    assert.ok(inspector.includes(content), 'Missing ' + file + ' in inspector')
    const escaped = content.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    assert.ok(playground.includes(escaped), 'Missing ' + file + ' in playground')
  }
}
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
      assert.match(await p.locator('h1').innerText(), /A browser engine\s*for AI agents\./)
      assert.equal(await p.getAttribute('.intro .blood-link', 'href'), 'https://blood-lang.org/')
      const mark = await p.locator('header .brand img').evaluate(async (img) => {
        await img.decode()
        return fetch(img.src).then((r) => r.text())
      })
      assert.equal(mark, readFileSync('site/mark.svg', 'utf8'))
      const source = await p.textContent('#blood-source code')
      assert.match(source, /pub fn verify/)
      assert.ok(readFileSync('src/agent.blood', 'utf8').includes(source))
      const version = await p.evaluate(() => fetch('/version.json').then((r) => r.json()))
      assert.equal(version.version, readFileSync('VERSION', 'utf8').trim())
      assert.equal(await p.locator('#motion').getAttribute('aria-label'), 'Play animation')
      const frame = (channel = 0) =>
        p.locator('#flow').evaluate((c, channel) => {
          const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
          let sum = 0
          for (let i = channel; i < data.length; i += 68) sum = (Math.imul(31, sum) + data[i]) >>> 0
          return sum
        }, channel)
      const a = await frame()
      const positions = await frame(3)
      await p.waitForTimeout(180)
      assert.equal(a, await frame())
      await p.click('#stack-view')
      assert.equal(await p.getAttribute('#stack-view', 'aria-pressed'), 'true')
      assert.notEqual(a, await frame())
      await p.click('#stack-view')
      assert.equal(a, await frame())
      await p.click('#motion')
      await p.waitForTimeout(290)
      assert.notEqual(a, await frame())
      // The matrix changes tone without moving or resizing any dots.
      assert.equal(await frame(3), positions)
      await p.click('#motion')
      const paused = await frame()
      await p.waitForTimeout(160)
      assert.equal(await frame(), paused)
      await p.click('#try')
      await p.locator('#extract-status').filter({ hasText: '4 matches' }).waitFor({ timeout: 10000 })
      const result = async () => JSON.parse(await p.textContent('#workbench pre'))
      assert.deepEqual((await result()).data.items, ['Viewport', 'Waypoint', 'Ledger', 'Palette'])
      await p.click('[data-selector=".version"]')
      assert.equal((await result()).data.items[0], 'v1.4.0')
      await p.click('[data-view="code"]')
      assert.match(await p.textContent('#workbench pre'), /"selector":".version"/)
      await p.click('#workbench .copy')
      await p
        .locator('#workbench .copy')
        .filter({ hasText: /Copied|Selected/ })
        .waitFor()
      await p.click('[data-view="html"]')
      assert.equal(
        await p.textContent('#workbench pre'),
        readFileSync('examples/directory.html', 'utf8'),
      )
      for (const selector of ['.nothing', '[', 'article .type']) {
        await p.fill('#selector', selector)
        await p.press('#selector', 'Enter')
        if (selector === '[') assert.match(await p.textContent('#workbench pre'), /Invalid CSS selector/)
        else if (selector === '.nothing') assert.equal((await result()).errors.items, 'missing')
        else assert.equal((await result()).data.items[2], 'EXTRACTION')
      }
      await p.click('#verify-tab')
      assert.equal(await p.isVisible('#workbench'), false)
      assert.equal(await p.isVisible('#verification'), true)
      await p.click('#extract-tab')
      assert.equal(await p.inputValue('#selector'), 'article .type')
      assert.equal((await result()).data.items[2], 'EXTRACTION')
      await p.keyboard.press('Control+k')
      await p.fill('#query', 'mcp')
      await p.press('#query', 'Enter')
      assert.match(await p.textContent('#install .command'), /cli.mjs mcp/)
      await p.click('#search')
      await p.fill('#query', 'doctor')
      await p.press('#query', 'ArrowDown')
      await p.keyboard.press('Enter')
      assert.equal(await p.locator('#troubleshoot').evaluate((el) => el.open), true)
      await p.click('#troubleshoot summary')
      for (const width of [320, 390, 768, 835, 1024, 1440]) {
        await p.setViewportSize({ width, height: 920 })
        if (width === 390) {
          await p.click('#try')
          assert.ok(await p.locator('#workbench').evaluate((el) => el.scrollWidth <= el.clientWidth))
          await p.click('#verify-tab')
          await p.click('#nav-toggle')
          assert.equal(await p.isVisible('#nav'), true)
          await p.keyboard.press('Escape')
          assert.equal(await p.isVisible('#nav'), false)
          await p.click('#nav-toggle')
          await p.click('#nav a[href="#engine"]')
          assert.equal(await p.isVisible('#nav'), false)
          await p.click('#open-menu')
          assert.equal(await p.textContent('#state'), 'Verified')
          assert.equal(await p.textContent('#distance'), '8 px')
          await p.locator('#gap').press('ArrowRight')
          assert.equal(await p.textContent('#distance'), '9 px')
          assert.equal(await p.textContent('#deviation'), '0, 1 px')
          assert.equal(await p.textContent('#state'), 'Rejected')
          await p.locator('#gap').press('ArrowLeft')
          assert.equal(await p.textContent('#state'), 'Verified')
          await p.click('#reset')
          assert.equal(await p.textContent('#state'), 'Ready')
          assert.equal(await p.textContent('#deviation'), '—')
        }
        assert.ok(
          await p
            .locator('h1')
            .evaluate((el) => el.offsetHeight < 2.1 * parseFloat(getComputedStyle(el).lineHeight)),
          'headline overflow ' + width,
        )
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
      const preview = p.locator('#preview canvas')
      const size = await preview.boundingBox()
      await preview.click({ position: { x: (size.width * 1082) / 1280, y: (size.height * 194) / 800 } })
      assert.equal(await p.textContent('#position'), '896, 224')
      await p.click('[data-jump="extract"]')
      assert.match(await p.textContent('#output'), /Viewport/)
      await p.click('[data-example="viewports"]')
      const args = ['cli.mjs', 'viewports', 'examples/directory.html', '--width', '900,1280']
      assert.equal(await p.textContent('#example .command'), 'node ' + args.join(' '))
      const resultViews = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' })).views
      assert.deepEqual(
        JSON.parse(await p.textContent('#output')).views,
        resultViews.map(({ viewport, controls }) => {
          const { name, box } = controls[0]
          return { viewport, controls: [{ name, box }] }
        }),
      )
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
        ['native', 'VEIN_BACKEND=native'],
        ['node', 'index.mjs'],
        ['mcp', 'cli.mjs mcp'],
        ['npm', 'npm run pack:beta'],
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
      for (const [i, fixture] of ['fixed', 'flow'].entries()) {
        const button = p.locator('[data-fixture="' + fixture + '"]')
        await button.click()
        assert.equal(await button.getAttribute('aria-pressed'), 'true')
        const data = await p
          .locator('#measurement a[download]')
          .nth(i)
          .evaluate((a) => fetch(a.href).then((r) => r.json()))
        assert.equal(data.fixture, fixture)
        const [baseline, updated] = ['base', 'vein'].map((engine) =>
          data.summary.find((row) => row.engine === engine),
        )
        assert.equal(baseline.completed, 3)
        assert.equal(updated.completed, 3)
        for (const row of [baseline, updated]) {
          const trials = data.trials.filter((t) => t.engine === row.engine)
          const median = (values) => values.sort((a, b) => a - b)[1]
          const crawls = trials.map((t) => t.rows.find((r) => r.name === 'crawl'))
          assert.equal(trials.length, 3)
          assert.ok(crawls.every((r) => r.n === 997))
          assert.equal(row.crawlPeakMiB, median(trials.map((t) => t.crawlPeakMiB)))
          assert.equal(row.pagesPerSecond, median(crawls.map((r) => r.perSec)))
          assert.equal(row.p95, median(crawls.map((r) => r.p95)))
        }
        assert.match(await p.textContent('#measurement'), new RegExp(data.pages + ' pages'))
        assert.ok((await p.textContent('#tests .key')).includes(data.revision.slice(0, 7)))
        const charts = p.locator('#tests .charts:visible figure')
        assert.equal(await charts.count(), 3)
        for (const [j, field] of ['pagesPerSecond', 'p95', 'crawlPeakMiB'].entries()) {
          const chart = charts.nth(j)
          const values = [baseline[field], updated[field]]
          const bars = chart.locator('div')
          assert.deepEqual(
            await bars.allTextContents(),
            values.map((n) => n.toFixed([0, 2, 1][j]) + [' pages/s', ' ms', ' MiB'][j]),
          )
          assert.deepEqual(
            await bars.evaluateAll((nodes) =>
              nodes.map((n) => n.style.getPropertyValue('--value').trim()),
            ),
            values.map((n) => ((n * 100) / Math.max(...values)).toFixed(2) + '%'),
          )
          const delta = Math.round((updated[field] / baseline[field] - 1) * 100)
          assert.equal(
            await chart.locator('figcaption span').textContent(),
            (delta > 0 ? '+' : '') + String(delta).replace('-', '−') + '%',
          )
        }
      }
      await p.click('[data-fixture="fixed"]')
      assert.ok(await p.isVisible('#fixed-results'))
      await p.click('#navigation-results summary')
      const navigation = await p
        .locator('#navigation-results a[download]')
        .evaluate((a) => fetch(a.href).then((r) => r.json()))
      assert.equal(navigation.trials.length, 12)
      const comparisons = await p.locator('#navigation-results dd').allTextContents()
      assert.equal(comparisons.length, 6)
      for (const { engine } of navigation.summary) {
        const runs = navigation.trials.filter((t) => t.engine === engine)
        assert.equal(runs.length, 2)
        const mean = (metric) => (runs.reduce((sum, t) => sum + metric(t), 0) / 2).toFixed(1)
        assert.ok(
          comparisons.includes(
            mean((t) => t.rows.find((r) => r.name === 'crawl').perSec) +
              ' pages/s · ' +
              mean((t) => t.crawlPeakMiB) +
              ' MiB',
          ),
        )
      }
      await p.click('#resize-results summary')
      for (const [i, backend] of ['native', 'wasm'].entries()) {
        const data = await p
          .locator('#resize-results a[download]')
          .nth(i)
          .evaluate((a) => fetch(a.href).then((r) => r.json()))
        assert.equal(data.runs, 4)
        const output = await p.innerText('#resize-results [data-backend="' + backend + '"]')
        assert.match(output, /Three widths/)
        assert.match(output, /First resize/)
        assert.match(output, /Warm p95/)
        for (const row of data.summary) {
          assert.ok(output.includes(row.reflowMs.toFixed(2)))
          assert.ok(output.includes(row.freshResizeMs.toFixed(2)))
        }
        for (const trial of data.trials) {
          assert.equal(trial.backend, backend)
          assert.equal(trial.rows.find((r) => r.name === 'reflow').n, 24)
          assert.equal(trial.rows.find((r) => r.name === 'freshResize').n, 16)
        }
      }
      await p.click('#retained-results summary')
      for (const [i, backend] of ['native', 'wasm'].entries()) {
        const report = await p
          .locator('#retained-results a[download]')
          .nth(i)
          .evaluate((a) => fetch(a.href).then((r) => r.json()))
        const output = await p.innerText('#retained-results [data-backend="' + backend + '"]')
        for (const row of report.summary) {
          assert.ok(output.includes(row.heapUsedDeltaMiB.toFixed(1)))
          assert.ok(output.includes(row.peakTreeMiB.toFixed(1)))
        }
      }
      await checkGuide(p)
      await p.click('#playground')
      await p.waitForURL('**/playground/')
      assert.equal(await p.locator('header .brand svg').count(), 1)
      assert.equal(await p.getAttribute('header a[href="/docs/"]', 'href'), '/docs/')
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
      await p.click('#geometry-report summary')
      const geometry = async () => JSON.parse(await p.textContent('#layout-report'))
      const report = await geometry()
      assert.equal(report.backend, 'wasm')
      assert.deepEqual(report.viewport, { width: 390, height: 800 })
      assert.equal(report.verified, true)
      assert.equal(report.placement.observedGap, 8)
      assert.deepEqual(report.menu, [110, 187, 264, 146])
      assert.equal(report.cards.length, 4)
      assert.equal(report.cards[0][2], 358)
      await p.click('#copy-report')
      await p
        .locator('#copy-report')
        .filter({ hasText: /Copied|Selected/ })
        .waitFor({ timeout: 3500 })
      await p.click('#geometry-report summary')
      await p.getByText('View HTML and CSS', { exact: true }).click()
      await p.click('#copy')
      await p
        .locator('#copy')
        .filter({ hasText: /Copied|Selected/ })
        .waitFor({ timeout: 3500 })
      const hash = '#width=390&stack=1&feature=1&menu=open'
      assert.equal(new URL(p.url()).hash, hash)
      assert.equal(await p.textContent('#command'), 'node examples/replay.mjs "' + hash + '"')
      assert.equal(await p.textContent('#link'), 'https://vein.cosmospan.com/playground/' + hash)
      for (const id of ['#share', '#copy-command']) {
        await p.click(id)
        await p
          .locator(id)
          .filter({ hasText: /Copied|Selected/ })
          .waitFor({ timeout: 3500 })
      }
      const anchored = await p.textContent('#source')
      const originPixel = () =>
        p
          .locator('#frame canvas')
          .evaluate((c) => [...c.getContext('2d').getImageData(14, 14, 1, 1).data])
      assert.deepEqual(await originPixel(), [244, 245, 247, 255])
      await p.click('#regression')
      assert.equal(await p.textContent('#menu'), '0, 0')
      assert.equal(await p.textContent('#target'), '110, 187')
      assert.equal(await p.textContent('#delta'), '-110, -187 px')
      assert.match(await p.textContent('#why'), /110 px right and 187 px down/)
      assert.ok(await p.isVisible('#expected'))
      await p.uncheck('#outline')
      assert.equal(await p.isVisible('#expected'), false)
      const raw = await p.locator('#frame canvas').evaluate((c) => c.toDataURL().split(',')[1])
      await p.check('#outline')
      assert.ok(await p.isVisible('#expected'))
      const saved = p.waitForEvent('download')
      await p.click('#save')
      assert.equal(readFileSync(await (await saved).path()).toString('base64'), raw)
      const misplaced = await geometry()
      assert.equal(misplaced.verified, false)
      assert.deepEqual(misplaced.menu.slice(0, 2), [0, 0])
      assert.equal(await p.textContent('#copy-report'), 'Copy JSON')
      assert.match(await p.textContent('#source'), /#menu \{ top: 0;/)
      assert.doesNotMatch(await p.textContent('#source'), /position-anchor:/)
      assert.deepEqual(await originPixel(), [23, 32, 44, 255])
      await p.reload()
      await p.locator('#result[data-status="Rejected"]').waitFor({ timeout: 5000 })
      assert.equal(await p.textContent('#menu'), '0, 0')
      assert.equal(await p.inputValue('#width'), '390')
      assert.ok(await p.isChecked('#stack'))
      assert.ok(await p.isChecked('#feature'))
      assert.deepEqual(await originPixel(), [23, 32, 44, 255])
      await p.click('#regression')
      assert.equal(await p.textContent('#source'), anchored)
      assert.equal(await p.textContent('#delta'), '0, 0 px')
      assert.equal(await p.isVisible('#expected'), false)
      assert.equal(await p.isVisible('#diagnosis'), false)
      assert.match(await p.textContent('#result'), /Verified/)
      assert.equal(await p.textContent('#menu'), '110, 187')
      assert.deepEqual(await originPixel(), [244, 245, 247, 255])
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
      for (const width of [320, 390, 768, 1024, 1440]) {
        await p.setViewportSize({ width, height: 920 })
        const canvas = await p.locator('#frame canvas').boundingBox()
        const overlay = await p.locator('#expected').boundingBox()
        const [x, y] = (await p.textContent('#target')).split(', ').map(Number)
        const scale = canvas.width / 390
        assert.ok(Math.abs(overlay.x - canvas.x - x * scale) < 1)
        assert.ok(Math.abs(overlay.y - canvas.y - y * scale) < 1)
        assert.ok(Math.abs(overlay.width - 264 * scale) < 1)
        assert.ok(Math.abs(overlay.height - 146 * scale) < 1)
        assert.ok(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          'playground overflow ' + width,
        )
      }
      await p.setViewportSize({ width: 390, height: 844 })
      await p.reload()
      await p.locator('#frame canvas').waitFor()
      assert.equal(await p.inputValue('#width'), '390')
      assert.equal(await p.textContent('#card'), '358 px')
      await p.setViewportSize({ width: 1440, height: 920 })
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
        'passed animation, reduced motion, six viewports, controls, navigation, documentation and WASM playground',
      )
    } finally {
      await b.close()
    }
  }
} finally {
  server.close()
}
