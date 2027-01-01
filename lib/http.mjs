import { createRequire } from 'node:module'
import { pipeline } from 'node:stream'

// Node 26's ESM namespace for http also initializes its Fetch implementation.
// Resolve only the selected client, after validating the URL.
const require = createRequire(import.meta.url)
let httpGet, httpsGet

// Keep the Fetch standard's bad-port protection when using Node's HTTP
// client. The origin, scheme, credentials and URL length are checked by scope.
const blocked = new Set([
  0, 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103,
  104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513,
  514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720,
  1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
])
const options = {
  headers: { Accept: 'text/html', 'Accept-Encoding': 'gzip, deflate, br', 'User-Agent': 'node' },
}
const decoders = new Map([
  ['gzip', 'createGunzip'],
  ['x-gzip', 'createGunzip'],
  ['deflate', 'createInflate'],
  ['br', 'createBrotliDecompress'],
])

// One request, no redirects. The deadline covers connection, response and
// decoding. Use the global keep-alive agent and release successful sockets.
export function readHTTP(url, limit) {
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.username ||
    url.password ||
    (url.port && blocked.has(Number(url.port)))
  )
    throw Error('disallowed HTTP URL')
  const get =
    url.protocol === 'https:'
      ? (httpsGet ??= require('node:https').get)
      : (httpGet ??= require('node:http').get)
  return new Promise((resolve, reject) => {
    let body,
      done = false
    const request = get(url, options, receive)
    const timer = setTimeout(() => fail(Error('document request timed out')), 12000)
    timer.unref()
    request.on('error', fail)
    request.on('upgrade', (_, socket) => {
      socket.destroy()
      fail(Error('unexpected protocol upgrade'))
    })
    function fail(error) {
      if (done) return
      done = true
      clearTimeout(timer)
      body?.destroy()
      request.destroy()
      reject(error)
    }
    function receive(response) {
      if (done) return response.destroy()
      body = response
      const { headers, statusCode } = response
      if (
        statusCode < 200 ||
        statusCode >= 300 ||
        !/^text\/html[ \t]*(?:;|$)/i.test(headers['content-type'] ?? '')
      )
        return fail(Error('expected HTML, HTTP ' + statusCode))
      if (statusCode === 204 || statusCode === 205) return fail(Error('expected HTML body'))
      const encoding = headers['content-encoding']?.toLowerCase()
      if (encoding && encoding !== 'identity') {
        const names = encoding
          .split(',')
          .map((name) => name.trim())
          .reverse()
        if (names.length > 5 || names.some((name) => !decoders.has(name)))
          return fail(Error('unsupported content encoding'))
        try {
          const zlib = require('node:zlib')
          body = pipeline(response, ...names.map((name) => zlib[decoders.get(name)]()), (error) => {
            if (error) fail(error)
          })
        } catch (error) {
          return fail(error)
        }
      } else if (Number(headers['content-length']) > limit)
        return fail(Error('document budget exceeded'))
      let bytes = 0,
        first,
        buffer
      body.on('error', fail)
      body.on('data', (chunk) => {
        if (done) return
        const end = bytes + chunk.length
        if (end > limit) return fail(Error('document budget exceeded'))
        if (!first && !buffer) first = chunk
        else {
          // Bound the number of retained buffers even for byte-sized chunks.
          if (!buffer || end > buffer.length) {
            const next = Buffer.allocUnsafe(Math.min(limit, Math.max(8192, bytes * 2, end)))
            ;(buffer ?? first).copy(next, 0, 0, bytes)
            first = undefined
            buffer = next
          }
          chunk.copy(buffer, bytes)
        }
        bytes = end
      })
      body.on('end', () => {
        if (done) return
        done = true
        clearTimeout(timer)
        // Preserve split UTF-8 sequences. Avoid stacking tiny stream views.
        resolve((buffer ?? first)?.toString('utf8', 0, bytes) ?? '')
      })
    }
  })
}
