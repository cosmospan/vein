// A single local session. Only the launching process chooses the source.
// Do not allow URL parameters, browser origins, file arguments or code evaluation.
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { z } from 'zod'
import { openSession } from './run.mjs'
import { formats } from './formats.mjs'
import { fields, viewport, expectation } from './schema.mjs'

const routes = new Map([
  ['/observe', [z.strictObject({}), (page) => page.observe()]],
  [
    '/read',
    [
      z.strictObject({ formats: z.array(z.enum(formats)).min(1).max(formats.length) }),
      (page, input) => page.read(input.formats),
    ],
  ],
  ['/extract', [z.strictObject({ fields }), (page, input) => page.extract(input.fields)]],
  ['/resize', [viewport, (page, input) => page.resize(input.width, input.height)]],
  [
    '/act',
    [
      z.strictObject({ ref: z.string().min(1).max(256), expect: expectation.optional() }),
      (page, input) => page.act(input.ref, input.expect),
    ],
  ],
  [
    '/capture',
    [
      z.strictObject({ format: z.enum(['png', 'pdf']).optional(), fullPage: z.boolean().optional() }),
      (page, input) => page.capture(input),
    ],
  ],
])
export async function serveHTTP(source, view) {
  const page = await openSession(source, view)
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
      try {
        const parts = []
        let length = 0
        for await (const part of req.iterator({ destroyOnReturn: false })) {
          length += part.length
          if (length > 65536) return reject(413, 'request too large')
          parts.push(part)
        }
        const [schema, action] = route
        const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts))
        const parsed = schema.safeParse(JSON.parse(raw))
        if (!parsed.success) return reject(400, 'invalid arguments')
        const output = action(page, parsed.data)
        res.setHeader('X-Vein-Snapshot', page.snapshot)
        if (Buffer.isBuffer(output)) {
          res.setHeader('Content-Type', parsed.data.format === 'pdf' ? 'application/pdf' : 'image/png')
          return res.end(output)
        }
        res.end(JSON.stringify(output))
      } catch {
        if (!res.headersSent) reject(400, 'invalid request or unsupported operation')
      }
    },
  )
  server.maxConnections = 16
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
