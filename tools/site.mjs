import { cpSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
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
cpSync('evidence/followup.json', output + '/measurements.json')
const player = read('build/demo.html')
  .replace(
    '<b>Vein</b>',
    '<a href="/" style="text-decoration:none" aria-label="Back to Vein"><b>← Vein</b></a>',
  )
  .replace('<title>', '<link rel="icon" href="/mark.svg"><title>')
  .replace('This offline demo', 'This demo')
writeFileSync(output + '/playground/index.html', player)
writeFileSync(output + '/version.json', JSON.stringify({ name: 'Vein Engine', version }))
writeFileSync(
  output + '/robots.txt',
  'User-agent: *\nAllow: /\nSitemap: https://vein.cosmospan.com/sitemap.xml\n',
)
writeFileSync(
  output + '/sitemap.xml',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://vein.cosmospan.com/</loc></url><url><loc>https://vein.cosmospan.com/playground/</loc></url></urlset>',
)
