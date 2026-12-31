import * as css from 'css-tree'
import { computeVariables, specifiedValue, substitute } from './variables.mjs'

const variables = Symbol('variables')
const emptyScope = Object.create(null)
const inheritable = [
  'color',
  'font-size',
  'font-weight',
  'font-family',
  'line-height',
  'text-align',
  'visibility',
]
const defaults = {
  h1: 'font-size:32px;font-weight:bold;margin:21px 0',
  h2: 'font-size:24px;font-weight:bold;margin:20px 0',
  h3: 'font-size:19px;font-weight:bold;margin:19px 0',
  p: 'margin:16px 0',
  dl: 'margin:16px 0',
  dd: 'margin-left:40px',
  ul: 'margin:16px 0;padding-left:40px',
  ol: 'margin:16px 0;padding-left:40px',
  b: 'font-weight:bold',
  strong: 'font-weight:bold',
  body: 'margin:8px',
  a: 'color:#0000ee;text-decoration:underline',
  button: 'background:#eee;padding:6px;text-align:center',
  pre: 'font-family:monospace',
}
function sides(value) {
  const [a, b = a, c = a, d = b] = value.split(/\s+/)
  return [a, b, c, d]
}
function declarations(block) {
  const out = []
  for (const d of block.children) {
    if (d.type !== 'Declaration') continue
    const v = specifiedValue(d.value),
      k = d.property.startsWith('--') ? d.property : d.property.toLowerCase()
    if (k === 'padding' || k === 'margin') {
      // A variable can supply multiple sides. Cascade each longhand now,
      // then expand the winning shorthand after substitution.
      const parts = typeof v === 'string' ? sides(v) : null
      for (const [i, dir] of ['top', 'right', 'bottom', 'left'].entries())
        out.push([k + '-' + dir, parts ? parts[i] : v, d.important, parts ? undefined : i])
    } else out.push([k === 'background' ? 'background-color' : k, v, d.important])
  }
  return out
}
const inline = (s) =>
  declarations(css.parse(s, { context: 'declarationList', parseCustomProperty: true }))
const userAgent = new Map(Object.entries(defaults).map(([tag, value]) => [tag, inline(value)]))
export function stylesheet(doc, warnings) {
  const tags = new Map(),
    classes = new Map(),
    other = [],
    cache = new Map()
  let count = 0
  for (const tag of doc.querySelectorAll('style')) {
    for (const r of css.parse(tag.textContent, { parseCustomProperty: true }).children) {
      if (r.type !== 'Rule' || r.prelude.type !== 'SelectorList') {
        warnings.add('unsupported CSS rule')
        continue
      }
      const props = declarations(r.block)
      for (const sel of r.prelude.children) {
        const str = css.generate(sel)
        if (str !== ':root' && /:|[+~]/.test(str)) {
          warnings.add('unsupported selector ' + str)
          continue
        }
        let rank = 0
        css.walk(sel, (n) => {
          rank +=
            {
              IdSelector: 10000,
              ClassSelector: 100,
              PseudoClassSelector: 100,
              AttributeSelector: 100,
              TypeSelector: n.name === '*' ? 0 : 1,
            }[n.type] ?? 0
        })
        if (++count > 2048) throw Error('CSS rule budget exceeded')
        const rule = [str, rank, props, count]
        const index = /^\.[\w-]+$/.test(str) ? classes : /^[a-z][\w-]*$/.test(str) ? tags : null
        if (!index) other.push(rule)
        else {
          const key = index === tags ? str : str.slice(1)
          if (!index.has(key)) index.set(key, [])
          index.get(key).push(rule)
        }
      }
    }
  }
  if (other.length > 512) throw Error('complex CSS rule budget exceeded')
  // Compile each complex selector once per scene, with bounded match storage.
  const matched = new WeakMap()
  let pairs = 0
  for (const rule of other) {
    for (const el of doc.querySelectorAll(rule[0])) {
      if (++pairs > 65536) throw Error('CSS match budget exceeded')
      if (!matched.has(el)) matched.set(el, [])
      matched.get(el).push(rule)
    }
  }
  const budget = { remaining: 4 * 1024 * 1024 }
  return (el, parent = {}) => {
    let local, pending
    const values = Object.create(null),
      scores = new Map()
    for (const key of inheritable) values[key] = parent[key]
    function apply(props, score) {
      for (const [k, v, strong, side] of props) {
        const n = score + (strong ? 1e8 : 0)
        if (n >= (scores.get(k) ?? -1)) {
          scores.set(k, n)
          if (k.startsWith('--')) {
            local ??= new Map()
            local.set(k, v)
          } else if (typeof v === 'string') {
            pending?.delete(k)
            values[k] = v
          } else {
            pending ??= new Map()
            pending.set(k, [v, side])
          }
        }
      }
    }
    const ua = userAgent.get(el.localName)
    if (ua) apply(ua, 0)
    // Preserve source order when indexed and complex selectors have equal specificity.
    const candidates = [...(tags.get(el.localName) || [])]
    if (classes.size)
      for (const key of el.classList) {
        const matches = classes.get(key)
        if (matches) candidates.push(...matches)
      }
    if (matched.has(el)) candidates.push(...matched.get(el))
    if (candidates.length > 1) candidates.sort((a, b) => a[3] - b[3])
    for (const [, rank, props] of candidates) apply(props, rank)
    const raw = el.getAttribute('style')
    if (raw) {
      let props = cache.get(raw)
      if (!props) {
        props = inline(raw)
        if (cache.size < 256) cache.set(raw, props)
      }
      apply(props, 1e6)
    }
    const inherited = parent[variables] ?? emptyScope
    const scope = local ? computeVariables(local, inherited, budget) : inherited
    if (scope !== emptyScope) values[variables] = scope
    if (pending) {
      const expanded = new Map()
      for (const [key, [value, side]] of pending) {
        if (!expanded.has(value)) expanded.set(value, substitute(value, scope, budget))
        const result = expanded.get(value)
        if (result === undefined) values[key] = inheritable.includes(key) ? parent[key] : undefined
        else values[key] = side === undefined ? result : sides(result)[side]
      }
    }
    return values
  }
}
export const px = (v, def = 0) =>
  /^\d+(?:\.\d+)?(?:px)?$/.test(v) ? Math.min(16384, Math.round(parseFloat(v))) : def
export const width = (v) =>
  v?.endsWith('%') ? -2 - Math.round(Math.min(100, Math.max(0, parseFloat(v) || 0)) * 100) : px(v, -1)
export function color(s) {
  if (!s || s === 'transparent') return null
  if (/^#[0-9a-f]{6}$/i.test(s)) return parseInt(s.slice(1), 16)
  if (/^#[0-9a-f]{3}$/i.test(s))
    return parseInt(
      s
        .slice(1)
        .split('')
        .map((c) => c + c)
        .join(''),
      16,
    )
  return { white: 0xffffff, black: 0, red: 0xff0000, blue: 255, green: 0x8000 }[s] ?? null
}
