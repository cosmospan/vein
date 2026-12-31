#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFile, writeFile } from 'node:fs/promises'
import { run, fields, config } from './lib/run.mjs'
import { scrape } from './lib/session.mjs'
import { crawl } from './lib/crawl.mjs'
const help =
  'vein observe|render|extract|run|crawl|mcp SOURCE [--job job.json] [--out frame.png] [--checkpoint state.json --resume --batch N --pages N --depth N --link SELECTOR]'
async function main() {
  const {
    values: v,
    positionals: [cmd, source, ...extra],
  } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(
        ['out', 'job', 'checkpoint', 'batch', 'pages', 'depth', 'link'].map((k) => [
          k,
          { type: 'string' },
        ]),
      ),
      resume: { type: 'boolean' },
      help: { type: 'boolean' },
      version: { type: 'boolean' },
    },
  })
  if (v.version) return console.log('vein 0.1.0-alpha.2')
  if (v.help || cmd === 'help') return console.log(help)
  if (!source || extra.length || !['observe', 'render', 'extract', 'run', 'crawl', 'mcp'].includes(cmd))
    throw Error(help)
  if (cmd === 'mcp') return (await import('./lib/mcp.mjs')).serve(source)
  const job = v.job ? config.parse(JSON.parse(await readFile(v.job, 'utf8'))) : {}
  if (['extract', 'crawl'].includes(cmd)) fields.parse(job.fields)
  if (cmd === 'crawl') {
    if (job.click || job.expect || job.waitFor || v.out) throw Error('crawl accepts static fields only')
    const result = await crawl(source, job.fields, {
      checkpoint: v.checkpoint,
      resume: v.resume,
      pages: +(v.pages ?? 10),
      depth: +(v.depth ?? 3),
      batch: +(v.batch ?? 1000),
      link: v.link,
    })
    console.log(JSON.stringify(result))
    if (result.finished && !result.complete) process.exitCode = 2
    return
  }
  if (cmd === 'render' && !v.out) throw Error('render requires --out')
  if (cmd !== 'run' && (job.click || job.expect)) throw Error('only run accepts actions')
  if (cmd === 'extract' && !v.out && !job.waitFor) {
    const result = await scrape(source, job.fields)
    console.log(JSON.stringify(result))
    if (!result.complete) process.exitCode = 2
    return
  }
  const { png, ...result } = await run(source, { ...job, capture: !!v.out })
  if (png) await writeFile(v.out, png, { flag: 'wx' })
  console.log(JSON.stringify(result))
  if (result.complete === false || (result.action && result.action.status !== 'verified'))
    process.exitCode = 2
}
main().catch((e) => {
  console.error(JSON.stringify({ error: e.message }))
  process.exitCode = 1
})
