import { parse } from 'parse5'
import { DOMParser } from 'linkedom'
import { backend } from './core.mjs'
import { extract } from './fields.mjs'
export { extract, select } from './fields.mjs'
import { randomUUID, createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { resolve, dirname, relative, isAbsolute, sep } from 'node:path'

export const digest = (s) => createHash('sha256').update(s).digest('hex')
export function asURL(source) {
  const url = /^(https?:|file:)/i.test(source) ? new URL(source) : pathToFileURL(resolve(source))
  url.hash = ''
  if (url.username || url.password || url.href.length > 4096) throw Error('invalid source')
  return url
}
export async function scope(source) {
  const start = asURL(source)
  const root = start.protocol === 'file:' ? await realpath(dirname(fileURLToPath(start))) : null
  return async (url) => {
    if (url.protocol !== start.protocol || url.origin !== start.origin || url.username || url.password)
      throw Error('outside origin')
    if (root) {
      const path = await realpath(fileURLToPath(url)),
        rel = relative(root, path)
      if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep) || !/\.html?$/i.test(path))
        throw Error('outside HTML directory')
      return path
    }
    return null
  }
}
const MAX = 4 * 1024 * 1024
export async function readSource(url, guard) {
  const file = await guard(url)
  if (file) {
    const st = await stat(file)
    if (!st.isFile() || st.size > MAX) throw Error('invalid or oversized HTML')
    return readFile(file, 'utf8')
  }
  const res = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    redirect: 'manual',
    headers: { Accept: 'text/html' },
  })
  if (!res.ok || !/^text\/html\b/i.test(res.headers.get('content-type') ?? '')) {
    await res.body?.cancel()
    throw Error('expected HTML, HTTP ' + res.status)
  }
  if (!res.body) throw Error('expected HTML body')
  const reader = res.body.getReader()
  try {
    let first,
      chunks,
      bytes = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if ((bytes += value.byteLength) > MAX) {
        await reader.cancel()
        throw Error('document budget exceeded')
      }
      if (!first) first = value
      else (chunks ??= [first]).push(value)
    }
    if (!first) return ''
    // Decode once even when a multibyte character spans two chunks.
    return chunks
      ? Buffer.concat(chunks, bytes).toString()
      : Buffer.from(first.buffer, first.byteOffset, first.byteLength).toString()
  } finally {
    reader.releaseLock()
  }
}
export function parseDoc(html, nodeLimit = 18000) {
  if (Buffer.byteLength(html) > MAX) throw Error('document budget exceeded')
  // Build the queryable DOM from the HTML5 parser's normalized tree once.
  // Reserializing and reparsing also risks changing raw text and escaped attributes.
  const doc = new DOMParser().parseFromString('', 'text/html')
  let count = 0
  function append(parent, node, depth) {
    if (++count > nodeLimit || depth > 80) throw Error('document complexity limit')
    if (node.nodeName === '#text') {
      if (Buffer.byteLength(node.value) > 2 * 1024 * 1024) throw Error('text budget exceeded')
      parent.appendChild(doc.createTextNode(node.value))
    } else if (node.nodeName === '#comment') {
      parent.appendChild(doc.createComment(node.data))
    } else if (node.tagName) {
      const el = doc.createElementNS(node.namespaceURI, node.tagName)
      for (const attr of node.attrs)
        el.setAttribute(attr.prefix ? attr.prefix + ':' + attr.name : attr.name, attr.value)
      for (const child of node.childNodes) append(el, child, depth + 1)
      if (node.content) append(el, node.content, depth + 1)
      parent.appendChild(el)
    } else if (node.childNodes) {
      for (const child of node.childNodes) append(parent, child, depth + 1)
    }
  }
  append(doc, parse(html), 0)
  return doc
}
// Static extraction skips CSS, layout, font measurement and framebuffer allocation.
// The evidence refers to source DOM order, not to computed visibility.
export function staticPage(html, source, fields) {
  const doc = parseDoc(html, 100000)
  const result = extract(doc, fields, {
    engine: 'vein',
    backend,
    mode: 'source-dom',
    source,
    snapshot: randomUUID(),
    digest: digest(html),
    observedAt: new Date().toISOString(),
    warnings: doc.querySelector('script') ? ['scripts inert in vein'] : [],
  })
  return { doc, result }
}
export async function scrape(source, fields) {
  const url = asURL(source)
  return staticPage(await readSource(url, await scope(url)), url.href, fields).result
}
