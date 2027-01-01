// Shared selector and Blood field validation for Node and the browser inspector.
import { field, clean } from './core.mjs'

const encoder = new TextEncoder()
const byteLength =
  typeof Buffer === 'undefined' ? (value) => encoder.encode(value).length : Buffer.byteLength

function validateSelector(selector) {
  if (typeof selector !== 'string' || !selector.trim() || selector.length > 256)
    throw Error('invalid selector')
}

export function select(root, selector) {
  validateSelector(selector)
  const nodes = Array.from(root.querySelectorAll(selector))
  if (nodes.length > 4096) throw Error('selector result limit')
  return nodes
}
export function validateFields(schema) {
  if (
    !schema ||
    Array.isArray(schema) ||
    typeof schema !== 'object' ||
    !Object.keys(schema).length ||
    Object.keys(schema).length > 64
  )
    throw Error('expected 1 to 64 fields')
  for (const [key, raw] of Object.entries(schema)) {
    const spec = typeof raw === 'string' ? { selector: raw } : raw
    if (
      !key.length ||
      key.length > 128 ||
      !spec ||
      Array.isArray(spec) ||
      typeof spec !== 'object' ||
      (spec.all !== undefined && typeof spec.all !== 'boolean') ||
      Object.keys(spec).some((k) => !['selector', 'attr', 'all'].includes(k))
    )
      throw Error('invalid field ' + key)
    if (
      spec.attr !== undefined &&
      (typeof spec.attr !== 'string' ||
        !/^(href|title|datetime|alt|src|data-[a-z0-9-]+)$/.test(spec.attr))
    )
      throw Error('unsupported attribute')
    validateSelector(spec.selector)
  }
}

export function extract(doc, schema, metadata) {
  validateFields(schema)
  const data = Object.create(null),
    evidence = Object.create(null),
    errors = Object.create(null)
  let remaining = 256 * 1024
  for (const [key, raw] of Object.entries(schema)) {
    const spec = typeof raw === 'string' ? { selector: raw } : raw
    const nodes = select(doc, spec.selector)
    const values = [],
      sizes = []
    let bytes = 0
    // Blood decides ambiguity from cardinality before checking byte limits.
    // Avoid reading potentially huge subtrees when a scalar cannot be unique.
    if (!spec.all && nodes.length > 1) sizes.length = nodes.length
    else
      for (const n of nodes) {
        const value = clean(spec.attr ? (n.getAttribute(spec.attr) ?? '') : n.textContent)
        const len = byteLength(value)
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
