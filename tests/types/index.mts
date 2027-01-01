import {
  Session,
  readDocument,
  serveBatch,
  doctor,
  backend,
  openSession,
  scrape,
  run,
  crawl,
  staticPage,
  type Job,
} from 'vein-engine'
import type { Buffer } from 'node:buffer'
const page = new Session('<h1>Hello</h1>')
const name: string = page.read().data.text
const links = await readDocument('test.html', ['links', 'tables'])
const url: string | null = links.data.links[0].url
// @ts-expect-error Markdown wasn't requested
links.data.markdown
const fields = { title: 'h1', items: { selector: 'li', all: true } } as const
const result = await scrape('test.html', fields)
const rows: string[] | null = result.data.items
const heading: string | null = result.data.title
const job = {
  click: 'button',
  expect: { selector: '#popup', below: true, gap: 4 },
  fields,
  capture: true,
} satisfies Job
const done = await run('test.html', job)
const png: Buffer = done.png
const pdf: Buffer = page.capture({ format: 'pdf' })
if (done.action.dispatched) console.log(done.action.snapshot)
const checked: string[] | null = done.data.items
const source = staticPage('<h1>Hello</h1>', 'about:blank', fields)
console.log(source.doc.body, doctor().backend === backend)
const opened = await openSession('test.html', { width: 390, height: 800 })
const ref = opened.observe().controls[0].ref
opened.act(ref)
const batch = await crawl('test.html', fields, { pages: 3 })
const items: string[] | null = batch.records[0].data.items
// @ts-expect-error CSS length is not a pixel count
opened.resize('390px', 640)
// @ts-expect-error Placement checks require below
opened.act(ref, { selector: '#panel', gap: 2 })
// @ts-expect-error Invalid document format
opened.read(['javascript'])
// @ts-expect-error SVG capture isn't supported
page.capture({ format: 'svg' })

const service = await serveBatch({ home: 'test.html' })
const address: string = service.url
const close: Promise<void> = service.close()
// @ts-expect-error Manifest entries must be strings
await serveBatch({ home: 1 })
