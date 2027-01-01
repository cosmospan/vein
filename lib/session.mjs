import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { backend, clean, outcome } from './core.mjs'
import { parseDoc, digest, extract, select } from './source.mjs'
import { checkDimensions } from './viewport.mjs'

// Preserve the original module entry point for callers using the DOM helpers.
export * from './source.mjs'

const require = createRequire(import.meta.url)
// Importing the public API for scrape() or crawl() needs no CSS or raster code.
let render

// Disabled fieldsets exempt descendants of their first direct legend.
function disabled(el) {
  if (el.hasAttribute('disabled')) return true
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.localName !== 'fieldset' || !p.hasAttribute('disabled')) continue
    let first = p.firstElementChild
    while (first && first.localName !== 'legend') first = first.nextElementSibling
    if (!first?.contains(el)) return true
  }
  return false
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
  #measurements
  refresh() {
    this.#layout(this.W, this.H, {})
  }
  resize(width, height) {
    return this.#layout(width, height, { previous: this.#measurements }, true)
  }
  #layout(width, height, measurements, observe = false) {
    // Only publish the new viewport and retire references after layout succeeds.
    checkDimensions(width, height)
    render ??= require('./render.mjs').render
    const frame = render(this.doc, width, height, this.opened, measurements)
    const fingerprint = digest(this.doc.documentElement.outerHTML + JSON.stringify([...this.opened]))
    const snapshot = this.id + ':' + (this.revision + 1)
    const refs = new Map()
    // Name normalization and hit testing can also fail. Finish them before
    // retiring the previous frame or publishing any of its replacement refs.
    const view = observe ? this.#view(frame, refs, snapshot, fingerprint, width, height) : undefined
    this.#measurements = measurements.next
    this.W = width
    this.H = height
    this.frame = frame
    this.refs = refs
    this.snapshot = snapshot
    this.revision++
    this.digest = fingerprint
    return view
  }
  read(names = ['text']) {
    return require('./document.mjs').sessionDocument(this, names)
  }
  capture({ format = 'png', fullPage = false } = {}) {
    if (!['png', 'pdf'].includes(format) || typeof fullPage !== 'boolean')
      throw Error('invalid capture options')
    // Keep CSS viewport units and media queries tied to the observed viewport.
    const frame = fullPage
      ? render(this.doc, this.W, this.H, this.opened, { previous: this.#measurements, fullPage })
      : this.frame
    if (format === 'png') return frame.png()
    const { PDFDocument } = require('@napi-rs/canvas')
    const pdf = new PDFDocument({ title: this.doc.title || 'Vein' })
    const canvas = frame.canvas
    const width = canvas.width * 0.75,
      height = canvas.height * 0.75
    const ctx = pdf.beginPage(width, height)
    ctx.drawImage(canvas, 0, 0, width, height)
    pdf.endPage()
    return pdf.close()
  }
  observe() {
    return this.#view(this.frame, this.refs, this.snapshot, this.digest, this.W, this.H)
  }
  #view(frame, refs, snapshot, digest, width, height) {
    let limitReached = false
    const controls = []
    for (const [el, n] of frame.elements) {
      const tag = el.localName
      if (
        !(tag === 'a' && el.hasAttribute('href')) &&
        !['button', 'input', 'select', 'textarea'].includes(tag) &&
        el.getAttribute('role') !== 'button'
      )
        continue
      if (controls.length === 256) {
        limitReached = true
        break
      }
      const ref = snapshot + ':' + n.idx + ':' + controls.length
      refs.set(ref, el)
      const supported = tag === 'button' && el.hasAttribute('popovertarget')
      controls.push({
        ref,
        role: el.getAttribute('role') || (el.localName === 'a' ? 'link' : el.localName),
        name: clean(el.getAttribute('aria-label') ?? el.textContent).slice(0, 180),
        box: n.box.slice(),
        actionable: supported && !disabled(el) && frame.front(el),
      })
    }
    return {
      engine: 'vein',
      backend,
      source: this.source,
      snapshot,
      digest,
      viewport: { width, height },
      controls,
      limitReached,
      warnings: frame.warnings.slice(),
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
    if (disabled(el) || !this.frame.front(el)) return fail('not_actionable')
    if (!el.matches('button[popovertarget]')) return fail('unsupported_action')
    const id = el.getAttribute('popovertarget'),
      target = this.doc.getElementById(id)
    if (
      !id ||
      !target?.hasAttribute('popover') ||
      select(this.doc, '[id]').filter((n) => n.id === id).length !== 1
    )
      return fail('ambiguous_target')
    const trigger = this.frame.elements.get(el).box.slice()
    if (expect !== undefined) {
      const { expectation } = require('./expectation.mjs')
      expect = expectation.parse(expect)
      select(this.doc, expect.selector)
    }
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
    const observed = node && this.frame.front(node) ? this.frame.elements.get(node).box.slice() : null
    // A different element matching the selector cannot prove the panel's placement.
    const result = outcome(trigger, observed, node && node !== target ? undefined : expect)
    if (matches.length > 1) result.status = 'ambiguous_result'
    else if (node && node !== target) result.status = 'unexpected_target'
    return { ...result, snapshot: this.snapshot }
  }
}
