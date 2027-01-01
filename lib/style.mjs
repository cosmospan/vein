import { parse, generate, walk } from './css.mjs'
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
  'pointer-events',
]
const defaults = {
  h1: 'font-size:2em;font-weight:bold;margin:0.67em 0',
  h2: 'font-size:1.5em;font-weight:bold;margin:0.83em 0',
  h3: 'font-size:1.17em;font-weight:bold;margin:1em 0',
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
function flexParts(value) {
  if (value === 'none') return ['0', '0', 'auto']
  if (value === 'auto') return ['1', '1', 'auto']
  if (value === 'initial') return ['0', '1', 'auto']
  const parts = value.split(/\s+/)
  const number = /^(?:\d*\.)?\d+$/
  const grow = number.test(parts[0]) ? parts.shift() : '1'
  const shrink = number.test(parts[0]) ? parts.shift() : '1'
  return [grow, shrink, parts.join(' ') || '0%']
}
function flexFlow(value) {
  const parts = value.split(/\s+/)
  const wrap = parts.find((p) => ['wrap', 'nowrap', 'wrap-reverse'].includes(p))
  return [parts.find((p) => p !== wrap) ?? 'row', wrap ?? 'nowrap']
}
function gridColumn(value) {
  const parts = value.split('/').map((s) => s.trim())
  return parts.length === 1 ? [value, 'auto'] : parts.length === 2 ? parts : ['invalid', 'invalid']
}
const shorthands = {
  'grid-column': [['grid-column-start', 'grid-column-end'], gridColumn],
  'flex-flow': [['flex-direction', 'flex-wrap'], flexFlow],
  'place-items': [['align-items', 'justify-items'], sides],
  'place-content': [['align-content', 'justify-content'], sides],
  'place-self': [['align-self', 'justify-self'], sides],
  margin: [['margin-top', 'margin-right', 'margin-bottom', 'margin-left'], sides],
  padding: [['padding-top', 'padding-right', 'padding-bottom', 'padding-left'], sides],
  gap: [['row-gap', 'column-gap'], sides],
  flex: [['flex-grow', 'flex-shrink', 'flex-basis'], flexParts],
}
function declarations(block) {
  const out = []
  for (const d of block.children) {
    if (d.type !== 'Declaration') continue
    const v = specifiedValue(d.value),
      k = d.property.startsWith('--') ? d.property : d.property.toLowerCase()
    if (Object.hasOwn(shorthands, k)) {
      const [keys, expand] = shorthands[k]
      const parts = typeof v === 'string' ? expand(v) : null
      for (const [i, key] of keys.entries())
        out.push([key, parts ? parts[i] : v, d.important, parts ? undefined : [expand, i]])
    } else out.push([k === 'background' ? 'background-color' : k, v, d.important])
  }
  return out
}
const inline = (s) => declarations(parse(s, { context: 'declarationList', parseCustomProperty: true }))
const userAgent = new Map(Object.entries(defaults).map(([tag, value]) => [tag, inline(value)]))
function matchesMedia(query, W, H, warnings) {
  return query
    .toLowerCase()
    .split(',')
    .some((branch) =>
      branch
        .trim()
        .split(/\s+and\s*/)
        .every((condition) => {
          if (condition === 'all' || condition === 'screen') return true
          if (condition === 'print') return false
          const orientation = /^\(orientation\s*:\s*(landscape|portrait)\)$/.exec(condition)
          if (orientation) return orientation[1] === (W > H ? 'landscape' : 'portrait')
          const match = /^\((?:(min|max)-)?(width|height)\s*:\s*((?:\d*\.)?\d+)(px|em|rem)\)$/.exec(
            condition,
          )
          if (!match) {
            warnings.add('unsupported media query')
            return false
          }
          const size = match[2] === 'width' ? W : H
          const limit = Number(match[3]) * (match[4] === 'px' ? 1 : 16)
          return match[1] === 'min' ? size >= limit : match[1] === 'max' ? size <= limit : size === limit
        }),
    )
}

function* rules(block, W, H, warnings, depth = 0) {
  if (depth > 32) throw Error('media query depth exceeded')
  for (const rule of block.children) {
    if (rule.type === 'Atrule' && rule.name.toLowerCase() === 'media' && rule.prelude && rule.block) {
      if (matchesMedia(generate(rule.prelude), W, H, warnings))
        yield* rules(rule.block, W, H, warnings, depth + 1)
    } else yield rule
  }
}
// Cache only bounded rule plans. Matches, inline styles, variable scopes and
// element references never cross documents. Viewport changes invalidate media.
const plans = new Map()
function compile(sources, W, H) {
  const warnings = new Set()
  const tags = new Map(),
    classes = new Map(),
    other = []
  let count = 0
  for (const source of sources) {
    for (const r of rules(parse(source, { parseCustomProperty: true }), W, H, warnings)) {
      if (r.type !== 'Rule' || r.prelude.type !== 'SelectorList') {
        warnings.add('unsupported CSS rule')
        continue
      }
      const props = declarations(r.block)
      for (const sel of r.prelude.children) {
        const str = generate(sel)
        if (str !== ':root' && /:/.test(str)) {
          warnings.add('unsupported selector ' + str)
          continue
        }
        let rank = 0
        walk(sel, (n) => {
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
  return { tags, classes, other, warnings }
}

const relative = /(-?(?:\d*\.)?\d+)(rem|em|vw|vh|vmin|vmax)\b/gi
const dimension =
  /^(?:min-|max-)?(?:width|height)$|^(?:(?:margin|padding)-\w+|flex-basis|border-radius|line-height|(?:row|column)-gap|grid-template-(?:columns|rows)|grid-auto-rows|top|left)$/
function units(v, em, rem, W, H) {
  return v.replace(relative, (_, number, unit) => {
    const scale = {
      em,
      rem,
      vw: W / 100,
      vh: H / 100,
      vmin: Math.min(W, H) / 100,
      vmax: Math.max(W, H) / 100,
    }[unit.toLowerCase()]
    return Number((number * scale).toFixed(5)) + 'px'
  })
}
export function stylesheet(
  doc,
  warnings,
  W = 1280,
  H = 800,
  styles = doc.querySelectorAll('style'),
  reuseTags = false,
) {
  const sources = []
  let size = 0
  for (const tag of styles) {
    const media = tag.getAttribute('media')
    if (media && !matchesMedia(media, W, H, warnings)) continue
    const source = tag.textContent
    sources.push(source)
    size += source.length
  }
  const key = size <= 8192 && sources.length <= 16 ? JSON.stringify([W, H, ...sources]) : null
  let plan = plans.get(key)
  if (!plan) {
    plan = compile(sources, W, H)
    if (key) {
      if (plans.size >= 8) plans.delete(plans.keys().next().value)
      plans.set(key, plan)
    }
  }
  const { tags, classes, other } = plan
  for (const message of plan.warnings) warnings.add(message)
  // Tag-only plans can retain a small tree of immutable computed styles.
  // The parent identity represents the entire inherited chain. Only the
  // renderer opts in and no DOM objects, inline values or variables enter it.
  const simple =
    reuseTags && key && !classes.size && !other.length
      ? (plan.styles ??= { children: new WeakMap([[emptyScope, new Map()]]), count: 0 })
      : null
  const root = doc.documentElement
  const cache = new Map()
  let rem = 16,
    applications = 0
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
  // Within this render only, identical rule lists under the same computed
  // parent have the same inherited values, custom properties and rem scale.
  let shared,
    entries = 0
  return (el, parent = emptyScope) => {
    const raw = el.getAttribute('style')
    const tag = el.localName
    const branch =
      !raw && simple && tag.length <= 64 && (el === root) === (parent === emptyScope)
        ? simple.children.get(parent)
        : undefined
    const hit = branch?.get(tag)
    if (hit) {
      if ((applications += hit.applied) > 1000000) throw Error('CSS application budget exceeded')
      if (el === root) rem = px(hit.values['font-size'], 16)
      return hit.values
    }
    const candidates = [...(tags.get(tag) || [])]
    if (classes.size)
      for (const key of el.classList) {
        const matches = classes.get(key)
        if (matches) candidates.push(...matches)
      }
    if (matched.has(el)) candidates.push(...matched.get(el))
    const reusable =
      !raw && el !== root && candidates.length <= 32 && (el.previousSibling || el.nextSibling)
    let key, siblings
    if (reusable) {
      key = el.localName.length + ':' + el.localName
      for (const rule of candidates) key += '/' + rule[3]
      siblings = shared?.get(parent)
      const prior = siblings?.get(key)
      if (prior) {
        // Charge the original work even on hits so limits remain identical.
        if ((applications += prior.applied) > 1000000) throw Error('CSS application budget exceeded')
        if ((budget.remaining -= prior.expanded) < 0) throw Error('CSS variable budget exceeded')
        return prior.values
      }
    }
    const before = applications,
      remaining = budget.remaining
    let local, pending
    const values = Object.create(null),
      scores = new Map()
    for (const key of inheritable) values[key] = parent[key]
    function apply(props, score) {
      if ((applications += props.length) > 1000000) throw Error('CSS application budget exceeded')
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
    if (candidates.length > 1) candidates.sort((a, b) => a[3] - b[3])
    for (const [, rank, props] of candidates) apply(props, rank)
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
        else values[key] = side === undefined ? result : side[0](result)[side[1]]
      }
    }
    const parentSize = px(parent['font-size'], 16)
    for (const key of scores.keys()) {
      if (!key.startsWith('--') && values[key]?.length > 4096) throw Error('CSS value budget exceeded')
    }
    let font = values['font-size']
    if (font) {
      if (/^(?:\d*\.)?\d+%$/.test(font)) font = (parseFloat(font) * parentSize) / 100 + 'px'
      else font = units(font, parentSize, rem, W, H)
      const size = px(font, NaN)
      if (!Number.isFinite(size) || size > 256) warnings.add('unsupported font-size')
      values['font-size'] = Math.min(256, Number.isFinite(size) ? size : parentSize) + 'px'
    }
    const em = px(values['font-size'], 16)
    if (el === root) rem = em
    for (const key of scores.keys()) {
      let v = values[key]
      if (!v || key.startsWith('--')) continue
      if (dimension.test(key)) {
        if (/(?:em|vw|vh|vmin|vmax)\b/i.test(v)) v = units(v, em, rem, W, H)
        if (key === 'line-height' && /^(?:\d*\.)?\d+%$/.test(v))
          v = Math.round((parseFloat(v) * em) / 100) + 'px'
        values[key] = v
        if (
          /^(?:auto|none|normal)$/.test(v) ||
          key === 'grid-template-columns' ||
          key === 'grid-template-rows' ||
          key === 'grid-auto-rows' ||
          (key === 'line-height' && /^(?:\d*\.)?\d+$/.test(v))
        )
          continue
        if ((key === 'width' || key === 'flex-basis') && /^(?:min|max|fit)-content$/.test(v)) continue
        if (/width$|^flex-basis$/.test(key) && (/^(?:\d*\.)?\d+%$/.test(v) || v.startsWith('calc(')))
          continue
        if ((key === 'top' || key === 'left') && (/anchor\(/.test(v) || v.startsWith('-'))) continue
        if (px(v, -1) < 0 || parseFloat(v) > 16384) warnings.add('unsupported ' + key + ' length')
      } else if (
        /^(?:transform|box-shadow|order|grid-(?:area|auto-.+|template)|z-index|float|aspect-ratio|font|white-space|border(?:-.+)?)$/.test(
          key,
        ) &&
        !['none', '0', 'auto'].includes(v)
      )
        warnings.add('unsupported ' + key)
      else if (
        (key === 'color' || key === 'background-color') &&
        v !== 'transparent' &&
        color(v) == null
      )
        warnings.add('unsupported ' + key)
      else if (key === 'display' && !['block', 'inline', 'flex', 'grid', 'none'].includes(v))
        warnings.add('unsupported display')
      else if (
        (key === 'overflow' && !['hidden', 'clip', 'visible'].includes(v)) ||
        key === 'overflow-x' ||
        key === 'overflow-y'
      )
        warnings.add('unsupported overflow')
    }
    if (branch && simple.count < 64 && !warnings.size && !local && !pending && scores.size <= 64) {
      branch.set(tag, { values: Object.freeze(values), applied: applications - before })
      simple.children.set(values, new Map())
      simple.count++
    } else if (reusable && entries < 256) {
      shared ??= new WeakMap()
      if (!siblings) shared.set(parent, (siblings = new Map()))
      siblings.set(key, {
        values,
        applied: applications - before,
        expanded: remaining - budget.remaining,
      })
      entries++
    }
    return values
  }
}
export const px = (v, def = 0) =>
  v != null && /^(?:(?:\d*\.)?\d+px|0+(?:\.0+)?)$/i.test(v)
    ? Math.min(16384, Math.round(parseFloat(v)))
    : def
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
  return (
    { white: 0xffffff, black: 0, red: 0xff0000, blue: 255, green: 0x8000, __proto__: null }[
      s.toLowerCase()
    ] ?? null
  )
}
