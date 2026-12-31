import { select, asURL, scope, readSource } from './source.mjs'
import { z } from 'zod'
export const fields = z.record(
  z.string().min(1).max(128),
  z.union([
    z.string().min(1).max(256),
    z.strictObject({
      selector: z.string().min(1).max(256),
      attr: z.string().optional(),
      all: z.boolean().optional(),
    }),
  ]),
)
export const expectation = z.strictObject({
  selector: z.string().min(1).max(256),
  below: z.boolean().optional(),
  edge: z.enum(['left', 'right']).optional(),
  gap: z.int().min(-16384).max(16384).optional(),
})
const dimension = z.int().min(1).max(4096)
export const viewport = z.strictObject({ width: dimension, height: dimension })
export const config = z.strictObject({
  viewport: viewport.optional(),
  fields: fields.optional(),
  click: z.string().min(1).optional(),
  expect: expectation.optional(),
  waitFor: z.string().optional(),
  capture: z.boolean().optional(),
})
export async function openSession(source, view) {
  const size = viewport.optional().parse(view)
  const url = asURL(source)
  const [html, { Session }] = await Promise.all([
    readSource(url, await scope(url)),
    import('./session.mjs'),
  ])
  return new Session(html, url.href, size?.width, size?.height)
}
export async function run(source, raw = {}) {
  if (arguments.length > 2) throw Error('engine selection is unsupported')
  const job = config.parse(raw)
  if (job.expect && !job.click) throw Error('expect requires a click')
  const session = await openSession(source, job.viewport)
  if (job.waitFor && !select(session.doc, job.waitFor).some((n) => session.frame.elements.has(n)))
    throw Error('static target unavailable')
  let action
  if (job.click) {
    session.observe()
    const matches = select(session.doc, job.click)
    const pair = [...session.refs].find(([, el]) => el === matches[0])
    if (matches.length !== 1 || !pair) throw Error('expected one visible control')
    action = session.act(pair[0], job.expect)
  }
  return {
    ...session.observe(),
    action,
    ...(job.fields ? session.extract(job.fields) : {}),
    png: job.capture ? session.frame.png() : undefined,
  }
}
