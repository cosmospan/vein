import { cpSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { buildGuide } from './guide.mjs'
const read = (f) => readFileSync(f, 'utf8')
const version = read('VERSION').trim()
if (
  version !== JSON.parse(read('package.json')).version ||
  !read('site/index.html').includes('v' + version)
)
  throw Error('version drift')
const output = 'edge/build'
rmSync(output, { recursive: true, force: true })
mkdirSync(output + '/playground', { recursive: true })
cpSync('site', output, { recursive: true })
// Show the exact function compiled into the live demo.
const verify = read('src/agent.blood').match(/@export\("vein_verify"\)[\s\S]*?^}/m)?.[0]
if (!verify) throw Error('Missing Blood verification example')
const highlighted = verify
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replace(/@export|\b(?:pub|fn|if|return|let|mut|for|in)\b/g, '<b>$&</b>')
  .replace(/\bi32\b|"vein_verify"/g, '<span>$&</span>')
// Render accessible, proportional bars from the exact reports offered for download.
let home = read('site/index.html').replace('<!-- verify -->', () => highlighted)
for (const [fixture, file] of [
  ['fixed', 'performance'],
  ['flow', 'flow'],
]) {
  const path = 'evidence/' + file + '.json'
  const data = JSON.parse(read(path))
  if (
    data.fixture !== fixture ||
    data.pages !== 997 ||
    data.runs !== 3 ||
    !data.revision.startsWith('23e64b1') ||
    !home.includes(data.revision.slice(0, 7))
  )
    throw Error('Unexpected benchmark revision or fixture')
  const builds = ['base', 'vein'].map((engine) => {
    const row = data.summary.find((t) => t.engine === engine)
    const trials = data.trials.filter((t) => t.engine === engine)
    if (
      row.completed !== data.runs ||
      trials.length !== data.runs ||
      trials.some((t) => t.backend !== 'native' || (engine === 'base' && t.version !== '21ded4e'))
    )
      throw Error('Incomplete native measurements')
    return row
  })
  const figures = [
    ['Warm throughput', 'pagesPerSecond', 0, 'pages/s'],
    ['Page latency · p95', 'p95', 2, 'ms'],
    ['Peak memory', 'crawlPeakMiB', 1, 'MiB'],
  ].map(([title, field, precision, unit]) => {
    const values = builds.map((row) => row[field])
    if (!values.every((n) => Number.isFinite(n) && n > 0)) throw Error('Invalid benchmark value')
    const delta = Math.round((values[1] / values[0] - 1) * 100)
    const sign = delta < 0 ? '−' : delta > 0 ? '+' : ''
    const bars = values.map(
      (n) =>
        `<div style="--value:${((100 * n) / Math.max(...values)).toFixed(2)}%">${n.toFixed(precision)} ${unit}</div>`,
    )
    return `<figure><figcaption>${title} <span>${sign}${Math.abs(delta)}%</span></figcaption>${bars.join('')}</figure>`
  })
  const chart = `<div class="charts" id="${fixture}-results"${fixture === 'flow' ? ' hidden' : ''}>${figures.join('')}</div>`
  home = home.replace('<!-- chart ' + fixture + ' -->', chart)
  cpSync(path, output + '/' + file + '.json')
}
const navigation = JSON.parse(read('evidence/navigation-rc.json'))
if (
  navigation.fixture !== 'fixed' ||
  navigation.pages !== 997 ||
  navigation.runs !== 2 ||
  !navigation.revision.startsWith('de155a0')
)
  throw Error('Unexpected navigation report')
const labels = new Map([
  ['vein', 'Vein native'],
  ['wasm', 'Vein WASM'],
  ['obscura', 'Obscura'],
  ['blood-browser', 'Blood Browser'],
  ['lightpanda', 'Lightpanda'],
  ['chromium', 'Chromium'],
])
home = home.replace(
  '<!-- navigation -->',
  Array.from(labels, ([engine, label]) => {
    const runs = navigation.trials.filter((t) => t.engine === engine)
    const summary = navigation.summary.find((t) => t.engine === engine)
    if (
      runs.length !== 2 ||
      summary?.completed !== 2 ||
      runs.some((t) => t.rows?.find((r) => r.name === 'crawl')?.n !== 997) ||
      ![summary.pagesPerSecond, summary.crawlPeakMiB].every(Number.isFinite)
    )
      throw Error('Incomplete navigation results for ' + engine)
    return (
      '<div><dt>' +
      label +
      '</dt><dd>' +
      summary.pagesPerSecond.toFixed(1) +
      ' pages/s · ' +
      summary.crawlPeakMiB.toFixed(1) +
      ' MiB</dd></div>'
    )
  }).join(''),
)
cpSync('evidence/navigation-rc.json', output + '/navigation.json')
for (const backend of ['native', 'wasm']) {
  const file = 'resize-' + backend + '.json'
  const source = 'evidence/reflow-' + backend + '.json'
  const data = JSON.parse(read(source))
  if (!data.revision.startsWith('5c96a7a') || data.runs !== 4) throw Error('Unexpected resize report')
  const pair = ['base', backend === 'native' ? 'vein' : 'wasm'].map((engine) => {
    const trials = data.trials.filter((t) => t.engine === engine)
    if (
      trials.length !== 4 ||
      trials.some((t) => t.backend !== backend || (engine === 'base' && t.version !== '055266f'))
    )
      throw Error('Unexpected resize baseline')
    return trials
  })
  function times(name, metric) {
    return (
      pair
        .map((trials) => {
          const values = trials
            .map((t) => t.rows.find((r) => r.name === name)[metric])
            .sort((a, b) => a - b)
          if (!values.every(Number.isFinite)) throw Error('Incomplete resize report')
          return ((values[1] + values[2]) / 2).toFixed(2)
        })
        .join(' → ') + ' ms'
    )
  }
  home = home.replace(
    '<!-- resize ' + backend + ' -->',
    'Three widths · p50 ' +
      times('threeWidths', 'p50') +
      '<br>First resize ' +
      times('firstResize', 'p50') +
      '<br>Fresh session · p50 ' +
      times('freshResize', 'p50') +
      '<br>Warm p50 ' +
      times('reflow', 'p50') +
      '<br>Warm p95 ' +
      times('reflow', 'p95'),
  )
  cpSync(source, output + '/' + file)

  const retainedFile = 'retained-' + backend + '.json'
  const report = JSON.parse(read('evidence/' + retainedFile))
  if (
    !report.revision.startsWith('55fc70c') ||
    report.pages !== 997 ||
    report.trials.length !== 8 ||
    report.summary.length !== 2 ||
    report.trials.some(
      (t) =>
        t.backend !== backend ||
        t.retained?.png.length !== 24 ||
        (t.engine === 'base' && t.version !== '055266f') ||
        t.retained.png.some((hash, i) => hash !== report.trials[0].retained.png[i]),
    )
  )
    throw Error('Unexpected retained session evidence')
  function memory(key) {
    return (
      report.summary
        .map((row, i) => {
          if (row.completed !== 4 || !Number.isFinite(row[key]) || row.engine !== pair[i][0].engine)
            throw Error('Incomplete retention results')
          return row[key].toFixed(1)
        })
        .join(' → ') + ' MiB'
    )
  }
  home = home.replace(
    '<!-- retained ' + backend + ' -->',
    'Added JS heap ' + memory('heapUsedDeltaMiB') + '<br>Peak tree RSS ' + memory('peakTreeMiB'),
  )
  cpSync('evidence/' + retainedFile, output + '/' + retainedFile)
}
writeFileSync(output + '/index.html', home)
for (const name of ['LICENSE', 'NOTICE']) cpSync(name, output + '/' + name + '.txt')
cpSync('build/inspect.js', output + '/inspect.js')
cpSync('evidence/followup.json', output + '/measurements.json')
const player = read('build/demo.html')
  .replace(
    /<b class="brand">[\s\S]*?<\/b\s*>/,
    '<a href="/" style="text-decoration:none" aria-label="Back to Vein">$&</a>',
  )
  .replace(
    '<style>',
    '<style>@font-face{font-family:Geist;src:url(/fonts/geist.woff2) format("woff2");font-weight:100 900;font-display:swap}',
  )
  .replace('<!-- guide -->', '<a href="/docs/">Docs</a> · ')
  .replace('<title>', '<link rel="icon" href="/mark.svg"><title>')
writeFileSync(output + '/playground/index.html', player)
buildGuide(output, version)
writeFileSync(output + '/version.json', JSON.stringify({ name: 'Vein Engine', version }))
writeFileSync(
  output + '/robots.txt',
  'User-agent: *\nAllow: /\nSitemap: https://vein.cosmospan.com/sitemap.xml\n',
)
writeFileSync(
  output + '/sitemap.xml',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://vein.cosmospan.com/</loc></url><url><loc>https://vein.cosmospan.com/playground/</loc></url><url><loc>https://vein.cosmospan.com/docs/</loc></url></urlset>',
)
