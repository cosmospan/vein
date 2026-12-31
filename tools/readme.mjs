// Run with Node 26 and Playwright Chromium after a development install.
// The banner shares the site's renderer. The example uses a real job and PNG.
import { chromium } from 'playwright'
import { readFileSync, mkdirSync } from 'node:fs'
import { run } from '../index.mjs'

const read = (file) => readFileSync(file, 'utf8')
const job = JSON.parse(read('examples/job.json'))
const result = await run('examples/directory.html', { ...job, capture: true })
if (!result.complete || result.action.status !== 'verified') throw Error('Example job failed')
const font = readFileSync('site/fonts/geist.woff2').toString('base64')
const style = `<style>
  @font-face{font-family:Geist;src:url(data:font/woff2;base64,${font})}
  *{box-sizing:border-box}
  body{margin:0;font-family:Geist,Arial,sans-serif}
  main{position:relative;overflow:hidden;width:960px;display:flex;align-items:center}
  header{display:flex;align-items:center;gap:14px;font:650 84px/1 Geist;letter-spacing:-5px}
  header svg{width:86px;fill:#ff2447}
  #banner{height:260px;padding-left:58px;color:#fafafa;background:#121316}
  #banner:before{position:absolute;inset:0;content:"";background:radial-gradient(#414145 .75px,transparent 1px) 0 0/8px 8px;mask-image:linear-gradient(90deg,transparent 28%,#000 85%)}
  #banner section{position:relative}
  p{font-size:26px;color:#eeeef2;letter-spacing:-1px;margin:16px 0 0}
  #flow{position:absolute;width:520px;height:auto;right:-14px;top:-89px;filter:brightness(1.32)}
  #sample{padding:22px;align-items:stretch;background:radial-gradient(#cbccd4 .8px,transparent 1px) 0 0/7px 7px #eeeef2;gap:16px}
  figure{margin:0;border-radius:9px;overflow:hidden;box-shadow:0 4px 14px #10112210}
  figcaption{background:white;color:#33343a;font:500 15px/38px Geist;display:flex;align-items:center;padding:0 15px;gap:10px}
  figcaption:before{content:'';width:12px;height:12px;background:radial-gradient(#dd0428 1.2px,transparent 1.6px) 0 0/4px 4px}
  figcaption span{margin-left:auto;color:#63656d;font:13px monospace}
  img{width:540px;display:block}
  .json{flex:1;background:#17181c;color:white}
  .json figcaption{background:#212227;color:white}
  .json span{color:#91e6bc}
  pre{font:15px/24px 'Liberation Mono',monospace;margin:22px 16px;color:#f3f3f4}
  b{font-weight:400;color:#97c8ff}
  i{color:#c3e8a5;font-style:normal}
</style>`
mkdirSync('docs', { recursive: true })
const browser = await chromium.launch()
try {
  const p = await browser.newPage({ deviceScaleFactor: 2, reducedMotion: 'reduce' })
  await p.setContent(
    style +
      `<main id="banner">
    <section><header>${read('site/mark.svg')}Vein</header>
    <p>A browser engine for AI agents.</p></section>
    <canvas width="680" height="580" id="flow"></canvas>
    <button hidden id="motion"></button><button hidden id="stack-view"></button>
  </main>`,
  )
  await p.addScriptTag({ path: 'site/flow.js' })
  await p.evaluate(() => document.fonts.ready)
  await p.locator('main').screenshot({ path: 'docs/vein.png' })
  const { status, trigger, observed } = result.action
  const list = (arr) => arr.join(', ')
  await p.setContent(
    style +
      `<main id="sample">
  <figure><figcaption>frame.png<span>1280 × 800</span></figcaption>
  <img src="data:image/png;base64,${result.png.toString('base64')}"></figure>
  <figure class="json"><figcaption>Result excerpt<span>✓ ${status}</span></figcaption>
  <pre>{
  <b>"action"</b>: {
    <b>"status"</b>: <i>"${status}"</i>,
    <b>"trigger"</b>: [${list(trigger)}],
    <b>"observed"</b>: [${list(observed)}]
  },
  <b>"data"</b>: {
    <b>"title"</b>: <i id="title"></i>,
    <b>"archive"</b>: <i id="archive"></i>
  },
  <b>"complete"</b>: <i>${result.complete}</i>
}</pre></figure></main>`,
  )
  await p.evaluate(async ({ title, archive }) => {
    document.querySelector('#title').textContent = JSON.stringify(title)
    document.querySelector('#archive').textContent = JSON.stringify(archive)
    await document.fonts.ready
    const pre = document.querySelector('pre')
    if (pre.scrollWidth > pre.clientWidth) throw Error('Example output overflows the figure')
  }, result.data)
  await p.locator('main').screenshot({ path: 'docs/verification.png' })
} finally {
  await browser.close()
}
