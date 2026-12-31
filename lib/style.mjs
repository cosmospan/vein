import * as css from 'css-tree'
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
  h1: 'font-size:32px;font-weight:bold',
  h2: 'font-size:24px;font-weight:bold',
  h3: 'font-size:19px;font-weight:bold',
  strong: 'font-weight:bold',
  body: 'margin:8px',
  a: 'color:#1550bd',
  button: 'background:#eee;padding:6px;text-align:center',
  pre: 'font-family:monospace',
}
function declarations(block) {
  const out = []
  for (const d of block.children) {
    if (d.type !== 'Declaration') continue
    const v = css.generate(d.value),
      k = d.property.toLowerCase()
    if (k === 'padding' || k === 'margin') {
      const [a, b = a, c = a, f = b] = v.split(/\s+/)
      for (const [i, dir] of ['top', 'right', 'bottom', 'left'].entries())
        out.push([k + '-' + dir, [a, b, c, f][i], d.important])
    } else out.push([k === 'background' ? 'background-color' : k, v, d.important])
  }
  return out
}
const inline = (s) => declarations(css.parse(s, { context: 'declarationList' }))
export function stylesheet(doc, warnings) {
  const rules = []
  for (const tag of doc.querySelectorAll('style')) {
    for (const r of css.parse(tag.textContent).children) {
      if (r.type !== 'Rule' || r.prelude.type !== 'SelectorList') {
        warnings.add('unsupported CSS rule')
        continue
      }
      for (const sel of r.prelude.children) {
        const str = css.generate(sel)
        if (/:|[+~]/.test(str)) {
          warnings.add('unsupported selector ' + str)
          continue
        }
        let rank = 0
        css.walk(sel, (n) => {
          rank +=
            {
              IdSelector: 10000,
              ClassSelector: 100,
              AttributeSelector: 100,
              TypeSelector: n.name === '*' ? 0 : 1,
            }[n.type] ?? 0
        })
        rules.push([str, rank, declarations(r.block)])
      }
    }
  }
  if (rules.length > 512) throw Error('CSS rule budget exceeded')
  return (el, parent = {}) => {
    const values = Object.create(null),
      scores = new Map()
    for (const key of inheritable) values[key] = parent[key]
    function apply(props, score) {
      for (const [k, v, strong] of props) {
        const n = score + (strong ? 1e8 : 0)
        if (n >= (scores.get(k) ?? -1)) {
          scores.set(k, n)
          values[k] = v
        }
      }
    }
    if (defaults[el.localName]) apply(inline(defaults[el.localName]), 0)
    for (const [sel, rank, props] of rules) if (el.matches(sel)) apply(props, rank)
    if (el.hasAttribute('style')) apply(inline(el.getAttribute('style')), 1e6)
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
