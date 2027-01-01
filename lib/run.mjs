import { select, asURL, scope, readSource } from './source.mjs'
import { parseViewport } from './viewport.mjs'
export async function openSession(source, view) {
  const size = view === undefined ? undefined : parseViewport(view)
  const url = asURL(source)
  const [html, { Session }] = await Promise.all([
    readSource(url, await scope(url)),
    import('./session.mjs'),
  ])
  return new Session(html, url.href, size?.width, size?.height)
}
export async function run(source, raw = {}) {
  if (arguments.length > 2) throw Error('engine selection is unsupported')
  const { config } = await import('./schema.mjs')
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
