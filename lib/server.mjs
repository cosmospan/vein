// Only the launching process chooses sources for either service.
// Do not allow URL parameters, browser origins, file arguments or code evaluation.
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { asURL, parseDoc, readSource, scope } from './source.mjs'
import { createCanvas } from './canvas.mjs'
import { parseViewport } from './viewport.mjs'
import { readDocument } from './document.mjs'
import { backend } from './core.mjs'
import { openSession } from './run.mjs'

export async function serveHTTP(source, view) {
  const { routes } = await import('./session-routes.mjs')
  const page = await openSession(source, view)
  const handlers = new Map()
  for (const [name, [schema, action]] of routes)
    handlers.set(name, (input) => action(page, schema.parse(input)))
  return listen(handlers, page)
}

// Each batch request reads its source anew. Only logical IDs cross the HTTP
// boundary. A request cannot change the manifest, follow links or submit code.
export async function serveBatch(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest))
    throw Error('expected a source manifest')
  const sources = new Map()
  for (const [id, source] of Object.entries(manifest)) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || typeof source !== 'string' || !source.trim())
      throw Error('invalid source manifest entry')
    if (sources.size >= 1024) throw Error('source manifest limit exceeded')
    sources.set(id, asURL(source).href)
  }
  if (!sources.size) throw Error('empty source manifest')
  const pool = []
  function source(input) {
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      !Object.hasOwn(input, 'id') ||
      !sources.has(input.id)
    )
      throw Error('unknown source')
    return sources.get(input.id)
  }
  async function screenshot(input) {
    const url = new URL(source(input))
    const { id, ...view } = input
    const { width, height } = parseViewport(view)
    if (width * height > 2097152) throw Error('batch pixel budget exceeded')
    const html = await readSource(url, await scope(url))
    const { drawSnapshot } = await import('./render.mjs')
    const index = pool.findIndex((c) => c.width === width && c.height === height)
    const canvas = index === -1 ? createCanvas(width, height) : pool.splice(index, 1)[0]
    try {
      drawSnapshot(parseDoc(html), canvas)
      const png = await canvas.encode('png', { compressionLevel: 1, filters: 8 })
      // Never pool a failed draw or a frame still owned by the encoder.
      if (width * height <= 1048576) {
        if (pool.length === 4) pool.shift().width = 1
        pool.push(canvas)
      } else canvas.width = 1
      return png
    } catch (error) {
      canvas.width = 1
      throw error
    }
  }
  async function markdown(input) {
    const url = source(input)
    if (Object.keys(input).length !== 1) throw Error('expected only id')
    const doc = await readDocument(url, ['markdown'])
    return doc.data.markdown
  }
  const tasks = new Map([
    ['/v1/screenshot', screenshot],
    ['/v1/markdown', markdown],
  ])
  return listen(tasks)
}

async function listen(routes, page) {
  // Limit active reads, DOMs and encodes independently of socket count.
  // Count queued/pipelined requests too. Transfer slots in FIFO order.
  const queue = []
  let active = 0
  async function batch(action, input, res) {
    if (active >= 4) await new Promise((resolve) => queue.push(resolve))
    else active++
    try {
      if (res.destroyed) return
      const output = await action(input)
      if (res.destroyed) return
      res.setHeader('X-Vein-Backend', backend)
      res.setHeader(
        'Content-Type',
        Buffer.isBuffer(output) ? 'image/png' : 'text/markdown; charset=utf-8',
      )
      // Hold the slot through backpressure, including pipelined responses.
      const closed = once(res, 'close')
      res.end(output)
      await closed
    } finally {
      if (queue.length) queue.shift()()
      else active--
    }
  }
  let pending = 0
  const token = randomBytes(32).toString('hex')
  const host = '127.0.0.1'
  const server = createServer(
    { requestTimeout: 10000, headersTimeout: 5000, connectionsCheckingInterval: 1000 },
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Type', 'application/json')
      function reject(status, error) {
        res.setHeader('Connection', 'close')
        res.writeHead(status).end(JSON.stringify({ error }))
      }
      if (
        req.headers.host !== host + ':' + server.address()?.port ||
        req.headers.origin !== undefined ||
        req.headers.authorization !== 'Bearer ' + token
      )
        return reject(403, 'access denied')
      if (req.method !== 'POST') return reject(405, 'use POST')
      const route = routes.get(req.url)
      if (!route) return reject(404, 'unknown route')
      if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? ''))
        return reject(415, 'expected application/json')
      if (Number(req.headers['content-length']) > 65536) return reject(413, 'request too large')
      if (!page && pending >= 16) return reject(503, 'batch busy')
      pending++
      try {
        const parts = []
        let length = 0
        for await (const part of req.iterator({ destroyOnReturn: false })) {
          length += part.length
          if (length > 65536) return reject(413, 'request too large')
          parts.push(part)
        }
        const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts))
        const input = JSON.parse(raw)
        if (!page) return await batch(route, input, res)
        const output = route(input)
        res.setHeader('X-Vein-Snapshot', page.snapshot)
        if (Buffer.isBuffer(output)) {
          res.setHeader('Content-Type', input.format === 'pdf' ? 'application/pdf' : 'image/png')
          return res.end(output)
        }
        res.end(JSON.stringify(output))
      } catch {
        if (!res.headersSent && !res.destroyed) reject(400, 'invalid request or unsupported operation')
      } finally {
        pending--
      }
    },
  )
  server.maxConnections = page ? 16 : 32
  server.setTimeout(15000)
  server.listen(0, host)
  await once(server, 'listening')
  const url = 'http://' + host + ':' + server.address().port
  return {
    url,
    token,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  }
}
