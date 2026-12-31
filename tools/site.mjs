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
writeFileSync(
  output + '/index.html',
  read('site/index.html').replace('<!-- verify -->', () => highlighted),
)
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
