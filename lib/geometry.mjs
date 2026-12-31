import { layoutV2 } from './core.mjs'
import { px } from './style.mjs'

const words = 32
const alignment = {
  __proto__: null,
  start: 0,
  'flex-start': 0,
  center: 1,
  end: 2,
  'flex-end': 2,
  stretch: 3,
}
const distribution = {
  __proto__: null,
  start: 0,
  'flex-start': 0,
  'space-between': 1,
  center: 2,
  'flex-end': 3,
  end: 3,
  'space-around': 4,
  'space-evenly': 5,
}

function length(value, fallback, warnings) {
  if (!value || value === 'auto' || value === 'none') return fallback
  if (/^(?:\d*\.)?\d+%$/.test(value) && parseFloat(value) <= 100)
    return -2 - Math.round(parseFloat(value) * 100)
  const size = px(value, -1)
  if (size >= 0) return size
  warnings.add('unsupported horizontal length')
  return fallback
}

function columns(value, tracks, warnings) {
  const first = tracks.length
  if (value && value !== 'none') {
    value = value.replace(/minmax\(0(?:px)?,((?:\d*\.)?\d+fr)\)/g, '$1')
    const repeat = /^repeat\((\d+),(.+)\)$/.exec(value)
    const parts = (repeat?.[2] ?? value).split(/\s+/)
    const count = repeat ? +repeat[1] : 1
    if (count > 0 && count * parts.length <= 128) {
      const pattern = parts.map((part) => {
        if (/^(?:\d*\.)?\d+fr$/.test(part)) {
          const factor = Math.round(parseFloat(part) * 100)
          if (factor > 0 && factor <= 10000) return -factor
        }
        return px(part, NaN)
      })
      if (pattern.every(Number.isFinite)) {
        if (first + parts.length * count > 65536) throw Error('grid track budget exceeded')
        for (let j = 0; j < count; j++) tracks.push(...pattern)
        return tracks.length - first
      }
    }
    warnings.add('unsupported grid-template-columns')
  }
  if (first >= 65536) throw Error('grid track budget exceeded')
  tracks.push(-100)
  return 1
}

function factor(value, fallback, warnings) {
  if (value == null) return fallback
  if (/^(?:\d*\.)?\d+$/.test(value) && +value >= 0 && +value <= 100) return Math.round(+value * 100)
  warnings.add('unsupported flex factor')
  return fallback
}

// Serialize computed styles once. The same bounded, pointer-free records go
// to the native ABI and the offline WebAssembly demo.
export function geometry(nodes, viewport, warnings) {
  const desc = new Int32Array(nodes.length * words)
  const tracks = []
  let count = 0
  for (const n of nodes) count += n.advance?.length ?? 0
  const adv = new Int32Array(count)
  let offset = 0
  for (const n of nodes) {
    const { s, pad, margin } = n
    const i = n.idx * words
    const flex = s.display === 'flex'
    const row = flex && (!s['flex-direction'] || s['flex-direction'] === 'row')
    const mode = n.tokens ? 3 : s.display === 'grid' ? 2 : row ? 1 : 0
    if (flex && !row) warnings.add('unsupported flex-direction')
    if (s['flex-wrap'] && !['wrap', 'nowrap'].includes(s['flex-wrap']))
      warnings.add('unsupported flex-wrap')
    if (s['grid-template-rows'] || s['grid-column'] || s['grid-row'])
      warnings.add('unsupported grid placement or rows')
    for (const [key, allowed] of [
      ['align-items', alignment],
      ['align-self', alignment],
      ['justify-content', distribution],
      ['align-content', distribution],
    ]) {
      const v = s[key]
      if (
        v &&
        allowed[v] === undefined &&
        v !== 'normal' &&
        !(key === 'align-content' && v === 'stretch') &&
        !(key === 'align-self' && v === 'auto')
      )
        warnings.add('unsupported ' + key)
    }
    const justify =
      s['justify-self'] && s['justify-self'] !== 'auto'
        ? s['justify-self']
        : n.parent?.s['justify-items']
    if (justify && !['normal', 'stretch', 'start', 'end', 'center'].includes(justify))
      warnings.add('unsupported grid item justification')
    if (s['box-sizing'] && !['border-box', 'content-box'].includes(s['box-sizing']))
      warnings.add('unsupported box-sizing')
    const item =
      n.parent?.s.display === 'flex' &&
      (!n.parent.s['flex-direction'] || n.parent.s['flex-direction'] === 'row')
    const basis = item && s['flex-basis'] && s['flex-basis'] !== 'auto' ? s['flex-basis'] : s.width
    const calc = basis?.startsWith('calc(') && /^calc\(([\d.]+%)\s+([+-])\s+([\d.]+px)\)$/.exec(basis)
    const borderBox =
      s['box-sizing'] === 'border-box' || (!s['box-sizing'] && n.el.localName === 'button')
    desc[i] = n.end
    desc[i + 1] = mode
    desc[i + 2] = length(calc ? calc[1] : basis, -1, warnings)
    desc[i + 3] = px(s.height, -1)
    desc[i + 4] = length(s['max-width'], 16384, warnings)
    desc.set(margin, i + 5)
    desc.set(pad, i + 9)
    desc[i + 13] = px(s['column-gap'])
    desc[i + 29] = tracks.length
    desc[i + 14] = mode === 2 ? columns(s['grid-template-columns'], tracks, warnings) : 1
    desc[i + 15] =
      mode === 3
        ? { center: 1, right: 2, end: 2 }[s['text-align']] || 0
        : (alignment[s['align-items']] ?? 3)
    desc[i + 16] = offset
    desc[i + 17] = n.advance?.length ?? 0
    desc[i + 18] = n.line
    desc[i + 19] = n.space
    const left = s['margin-left'] === 'auto',
      right = s['margin-right'] === 'auto'
    desc[i + 20] = left ? (right ? 1 : 2) : right ? 3 : 0
    desc[i + 21] = distribution[s['justify-content']] ?? 0
    desc[i + 22] = px(s['min-height'])
    desc[i + 23] = +(mode === 0 && !flex) | (borderBox ? 0 : 2) | (s['flex-wrap'] === 'wrap' ? 4 : 0)
    if (s['margin-top'] === 'auto') desc[i + 23] |= 16
    if (s['margin-bottom'] === 'auto') desc[i + 23] |= 32
    desc[i + 23] |= ((distribution[s['align-content']] ?? -1) + 1) << 6
    if (n.parent?.s.display === 'grid') desc[i + 23] |= (((alignment[justify] ?? 3) + 1) % 4) << 9
    desc[i + 24] = length(s['min-width'], 0, warnings)
    desc[i + 25] = px(s['max-height'], 1000000000)
    desc[i + 26] = mode === 2 || flex ? px(s['row-gap']) : 0
    desc[i + 27] = factor(s['flex-grow'], 0, warnings)
    desc[i + 28] = factor(s['flex-shrink'], 100, warnings)
    if (calc) desc[i + 30] = px(calc[3]) * (calc[2] === '-' ? -1 : 1)
    desc[i + 31] = alignment[s['align-self']] ?? -1
    if (n.advance) {
      adv.set(n.advance, offset)
      offset += n.advance.length
    }
  }
  const boxes = new Int32Array(nodes.length * 4)
  const pos = new Int32Array(adv.length * 2)
  const result = layoutV2(desc, adv, Int32Array.from(tracks), boxes, pos, viewport)
  if (result < 0) throw Error('invalid layout ' + result)
  for (const n of nodes) {
    if (!n.advance) continue
    const start = desc[n.idx * words + 16] * 2
    n.pos = pos.subarray(start, start + n.advance.length * 2)
  }
  return boxes
}
