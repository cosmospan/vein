import { chromium } from 'playwright'
const browser = await chromium.launch()
try {
  const p = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' })
  await p.goto(process.argv[2] || 'http://127.0.0.1:8176')
  await p.evaluate(() => document.fonts.ready)
  await p.addStyleTag({
    content:
      'nav,#search,.repo,.actions,.art-tools,.studio,.block,footer,.release{display:none}header{position:absolute;top:30px;width:100%;border:none;background:none;backdrop-filter:none}.hero{height:630px;padding:0}.intro{padding:45px 0 0}.brand{font-size:36px}',
  })
  await p.screenshot({ path: 'site/cover.png' })
} finally {
  await browser.close()
}
