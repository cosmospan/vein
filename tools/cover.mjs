import { chromium } from 'playwright'
const browser = await chromium.launch()
try {
  const p = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' })
  await p.goto(process.argv[2] || 'http://127.0.0.1:8176')
  await p.evaluate(() => document.fonts.ready)
  await p.addStyleTag({
    content:
      'nav,.repo,.actions,#motion,.strip,.block,footer,.tag{display:none}header{position:absolute;top:48px;left:7%;z-index:4}.hero-inner{height:630px}.intro{padding:42px 0 0}.hero{border:0}h1{font-size:63px}.art{right:-5%}.brand{font-size:34px}',
  })
  await p.screenshot({ path: 'site/cover.png' })
} finally {
  await browser.close()
}
