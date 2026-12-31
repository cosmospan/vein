import { parse } from 'parse5'
import { parseHTML } from 'linkedom'
import { render } from './render.mjs'
import { backend, field, clean, outcome } from './core.mjs'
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
  const chunks = []
  let bytes = 0
  for await (const chunk of res.body) {
    if ((bytes += chunk.length) > MAX) throw Error('document budget exceeded')
    chunks.push(chunk)
  }
  if (chunks.length === 1) {
    const chunk = chunks[0]
    return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString()
  }
  return Buffer.concat(chunks, bytes).toString()
}
export function parseDoc(html, nodeLimit = 18000) {
  if (Buffer.byteLength(html) > MAX) throw Error('document budget exceeded')
  // Build the queryable DOM from the HTML5 parser's normalized tree once.
  // Reserializing and reparsing also risks changing raw text and escaped attributes.
  const doc = parseHTML('').document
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
export function select(root, selector) {
  if (typeof selector !== 'string' || !selector.trim() || selector.length > 256)
    throw Error('invalid selector')
  const nodes = Array.from(root.querySelectorAll(selector))
  if (nodes.length > 4096) throw Error('selector result limit')
  return nodes
}
export function extract(doc, schema, metadata) {
  if (
    !schema ||
    Array.isArray(schema) ||
    typeof schema !== 'object' ||
    !Object.keys(schema).length ||
    Object.keys(schema).length > 64
  )
    throw Error('expected 1 to 64 fields')
  const data = Object.create(null),
    evidence = Object.create(null),
    errors = Object.create(null)
  let remaining = 256 * 1024
  for (const [key, raw] of Object.entries(schema)) {
    const spec = typeof raw === 'string' ? { selector: raw } : raw
    if (
      !spec ||
      typeof spec !== 'object' ||
      (spec.all != null && typeof spec.all !== 'boolean') ||
      Object.keys(spec).some((k) => !['selector', 'attr', 'all'].includes(k))
    )
      throw Error('invalid field ' + key)
    if (spec.attr != null && !/^(href|title|datetime|alt|src|data-[a-z0-9-]+)$/.test(spec.attr))
      throw Error('unsupported attribute')
    const nodes = select(doc, spec.selector)
    const values = [],
      sizes = []
    let bytes = 0
    for (const n of nodes) {
      const value = clean(spec.attr ? (n.getAttribute(spec.attr) ?? '') : n.textContent)
      const len = Buffer.byteLength(value)
      sizes.push(len)
      if ((bytes += len) > remaining) break
      values.push(value)
    }
    const code = field(Int32Array.from(sizes), +!!spec.all, remaining)
    if (code !== 0) {
      errors[key] = ['', 'missing', 'ambiguous', 'incomplete_list', 'output_limit'][code] ?? 'invalid'
      data[key] = null
      continue
    }
    remaining -= bytes
    data[key] = spec.all ? values : values[0]
    evidence[key] = {
      snapshot: metadata.snapshot,
      selector: spec.selector,
      attr: spec.attr ?? null,
      indices: values.map((_, i) => i),
    }
  }
  return { ...metadata, data, evidence, errors, complete: !Object.keys(errors).length }
}
export class Session {
  constructor(html, source = 'about:blank', W = 1280, H = 800) {
    this.source = source
    this.W = W
    this.H = H
    this.id = randomUUID()
    this.revision = 0
    this.doc = parseDoc(html)
    this.opened = new Set()
    this.refresh()
  }
  refresh() {
    this.frame = render(this.doc, this.W, this.H, this.opened)
    this.refs = new Map()
    this.snapshot = this.id + ':' + ++this.revision
    this.digest = digest(this.doc.documentElement.outerHTML + JSON.stringify([...this.opened]))
  }
  observe() {
    const controls = []
    for (const [el, n] of this.frame.elements) {
      const tag = el.localName
      if (
        !(tag === 'a' && el.hasAttribute('href')) &&
        !['button', 'input', 'select', 'textarea'].includes(tag) &&
        el.getAttribute('role') !== 'button'
      )
        continue
      const ref = this.snapshot + ':' + n.idx + ':' + controls.length
      this.refs.set(ref, el)
      const supported = tag === 'button' && el.hasAttribute('popovertarget')
      controls.push({
        ref,
        role: el.getAttribute('role') || (el.localName === 'a' ? 'link' : el.localName),
        name: clean(el.getAttribute('aria-label') ?? el.textContent).slice(0, 180),
        box: n.box,
        actionable: supported && !el.hasAttribute('disabled') && this.frame.front(el),
      })
      if (controls.length === 256) break
    }
    return {
      engine: 'vein',
      backend,
      source: this.source,
      snapshot: this.snapshot,
      digest: this.digest,
      controls,
      limitReached: controls.length === 256,
      warnings: this.frame.warnings,
    }
  }
  extract(schema) {
    return extract(this.doc, schema, {
      engine: 'vein',
      backend,
      source: this.source,
      snapshot: this.snapshot,
      digest: this.digest,
      observedAt: new Date().toISOString(),
    })
  }
  act(ref, expect) {
    const el = this.refs.get(ref)
    const fail = (status) => ({ status, dispatched: false })
    if (!el) return fail('stale_ref')
    if (el.hasAttribute('disabled') || !this.frame.front(el)) return fail('not_actionable')
    if (!el.matches('button[popovertarget]')) return fail('unsupported_action')
    const id = el.getAttribute('popovertarget'),
      target = this.doc.getElementById(id)
    if (
      !id ||
      !target?.hasAttribute('popover') ||
      select(this.doc, '[id]').filter((n) => n.id === id).length !== 1
    )
      return fail('ambiguous_target')
    const trigger = this.frame.elements.get(el).box
    if (expect) select(this.doc, expect.selector)
    const previous = new Set(this.opened)
    const mode = el.getAttribute('popovertargetaction') || 'toggle'
    if (mode === 'hide' || (mode === 'toggle' && this.opened.has(id))) this.opened.delete(id)
    else this.opened.add(id)
    try {
      this.refresh()
    } catch (e) {
      this.opened = previous
      throw e
    }
    const matches = expect ? select(this.doc, expect.selector) : []
    const node = matches.length === 1 ? matches[0] : null
    const observed = node && this.frame.front(node) ? this.frame.elements.get(node).box : null
    const result = outcome(trigger, observed, expect)
    if (matches.length > 1) result.status = 'ambiguous_result'
    else if (node && node !== target) result.status = 'unexpected_target'
    return { ...result, snapshot: this.snapshot }
  }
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
