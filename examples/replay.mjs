import { readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { Session, backend } from '../index.mjs'
import { layoutHTML, parseLayout, playground } from './layout.mjs'

async function replay() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { out: { type: 'string' } },
  })
  const [link] = positionals
  if (positionals.length !== 1 || !(link.startsWith('#') || link.startsWith(playground + '#')))
    throw Error('Usage: node examples/replay.mjs "PLAYGROUND_LINK" [--out FILE]')
  const settings = parseLayout(link.slice(link.indexOf('#')))
  const read = (name) => readFile(new URL(name, import.meta.url), 'utf8')
  const html = layoutHTML(await read('directory.html'), settings)
  const job = JSON.parse(await read('job.json'))
  const page = new Session(html, 'directory.html', settings.width, 800)
  const control = page.observe().controls.find((c) => c.name === 'Categories')
  const action = settings.menu === 'closed' ? null : page.act(control.ref, job.expect)
  const { data, complete, errors } = page.extract(job.fields)
  if (values.out !== undefined) await writeFile(values.out, page.frame.png(), { flag: 'wx' })
  console.log(
    JSON.stringify({
      backend,
      settings,
      button: control.box,
      action,
      data,
      complete,
      errors,
      warnings: page.frame.warnings,
    }),
  )
  if (!complete || (action && action.status !== 'verified')) process.exitCode = 2
}
replay().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
