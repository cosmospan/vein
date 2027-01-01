import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { render } from './render.mjs'
import { backend, clean, outcome } from './core.mjs'
import { parseDoc, digest, extract, select } from './source.mjs'

// Preserve the original module entry point for callers using the DOM helpers.
export * from './source.mjs'

const require = createRequire(import.meta.url)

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
    this.#layout(this.W, this.H)
  }
  resize(width, height) {
    this.#layout(width, height, { previous: this.#measurements, next: new WeakMap() })
    return this.observe()
  }
  #layout(width, height, measurements) {
    // Only publish the new viewport and retire references after layout succeeds.
    if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 4096))
      throw Error('bad viewport')
    const frame = render(this.doc, width, height, this.opened, measurements)
    const fingerprint = digest(this.doc.documentElement.outerHTML + JSON.stringify([...this.opened]))
    this.#measurements = measurements?.next
    this.W = width
    this.H = height
    this.frame = frame
    this.refs = new Map()
    this.snapshot = this.id + ':' + ++this.revision
    this.digest = fingerprint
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
      viewport: { width: this.W, height: this.H },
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
    const observed = node && this.frame.front(node) ? this.frame.elements.get(node).box : null
    // A different element matching the selector cannot prove the panel's placement.
    const result = outcome(trigger, observed, node && node !== target ? undefined : expect)
    if (matches.length > 1) result.status = 'ambiguous_result'
    else if (node && node !== target) result.status = 'unexpected_target'
    return { ...result, snapshot: this.snapshot }
  }
}
