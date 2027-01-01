import { layoutV2 } from './core.mjs'
import { px } from './style.mjs'

const words = 32
const intrinsic = {
  __proto__: null,
  'min-content': -20001,
  'max-content': -20002,
  'fit-content': -20003,
}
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

// Bound expansion before copying any track. Unsupported lists fall back as
// a whole, so a partial repeat never shifts a later grid's track offsets.
function trackList(value, rows, definite) {
  const result = []
  // css-tree can serialize adjacent percentage and identifier tokens as
  // "25%auto". Restore their boundary before splitting the track list.
  const source = value
    .replace(/%(?=[^\s)])/g, '% ')
    .replace(/minmax\(0(?:px)?,((?:\d*\.)?\d+fr)\)/g, '$1')
  const token = /(?:repeat\((\d+),([^()]+)\)|([^\s()]+))(?:\s+|$)/gy
  while (token.lastIndex < source.length) {
    const match = token.exec(source)
    if (!match) return
    const count = Number(match[1] ?? 1)
    const parts = (match[2] ?? match[3]).split(/\s+/)
    if (!count || result.length + count * parts.length > 128) return
    const pattern = parts.map((part) => {
      if (rows && part === 'auto') return 16385
      if (definite && /^(?:\d*\.)?\d+%$/.test(part) && parseFloat(part) <= 100)
        return 20000 + Math.round(parseFloat(part) * 100)
      if (definite && /^(?:\d*\.)?\d+fr$/.test(part)) {
        const factor = Math.round(parseFloat(part) * 100)
        if (factor > 0 && factor <= 10000) return -factor
      }
      return parseFloat(part) > 16384 ? NaN : px(part, NaN)
    })
    if (!pattern.every(Number.isFinite)) return
    for (let i = 0; i < count; i++) result.push(...pattern)
  }
  return result
}
function appendTracks(s, key, tracks, warnings, definite = true) {
  const rows = key !== 'grid-template-columns'
  const implicit = key === 'grid-auto-rows'
  const value = s[key]
  let list
  if (value && value !== (implicit ? 'auto' : 'none')) {
    if (!implicit || !value.includes('repeat(')) list = trackList(value, rows, definite)
    if (!list) warnings.add('unsupported ' + key)
  }
  list ??= rows ? [] : [-100]
  if (tracks.length + list.length > 65536) throw Error('grid track budget exceeded')
  tracks.push(...list)
  return list.length
}

// Numeric lines count from either edge of the explicit grid. Zero is
// reserved for auto placement in Blood. A negative result encodes a span.
function gridLine(value, count) {
  if (value == null || value === 'auto') return 0
  const span = /^(?:span\s+(\d+)|(\d+)\s+span)$/.exec(value)
  if (span) {
    const n = Number(span[1] ?? span[2])
    return n >= 1 && n <= count ? -n : NaN
  }
  if (!/^[+-]?\d+$/.test(value)) return NaN
  const n = Number(value)
  if (!n || Math.abs(n) > count + 1) return NaN
  return n < 0 ? count + 2 + n : n
}

function placeColumn(s, count, tracks, warnings) {
  const a = gridLine(s['grid-column-start'], count)
  const b = gridLine(s['grid-column-end'], count)
  let start = 0,
    span = 1
  if (a > 0 && b > 0) {
    start = Math.min(a, b)
    span = Math.abs(a - b) || 1
  } else {
    span = Math.max(1, -a, -b)
    if (a > 0) start = a
    else if (b > 0) start = b - span
  }
  if (!Number.isFinite(span) || (a < 0 && b < 0) || (b > 0 && start < 1) || start + span > count + 1) {
    warnings.add('unsupported grid column placement')
    return 0
  }
  if (!start && span === 1) return 0
  if (tracks.length + 2 > 65536) throw Error('grid track budget exceeded')
  tracks.push(start, span)
  return 1 << 22
}

// start/end are physical in the supported LTR writing mode. flex-start
// and flex-end follow the reversed axis inside the Blood placement pass.
function oriented(keyword, reverse) {
  if (reverse && keyword === 'start') return 'end'
  if (reverse && keyword === 'end') return 'start'
  return keyword
}

function factor(value, fallback, warnings) {
  if (value == null) return fallback
  if (/^(?:\d*\.)?\d+$/.test(value) && +value >= 0 && +value <= 100) return Math.round(+value * 100)
  warnings.add('unsupported flex factor')
  return fallback
}

const alignmentProperties = [
  ['align-items', alignment],
  ['align-self', alignment],
  ['justify-content', distribution],
  ['align-content', distribution],
]

const textAlign = { __proto__: null, center: 1, right: 2, end: 2 }

// Reuse the same Blood wrapping and alignment on the final content width.
// The box has already been sized and placed, only word positions are needed.
export function positionText(n, align) {
  const width = Math.max(0, n.box[2] - n.pad[1] - n.pad[3])
  const d = new Int32Array(words)
  d[0] = 1
  d[1] = 3
  d[2] = width
  d[3] = -1
  d[4] = 16384
  d[14] = 1
  d[15] = textAlign[align] ?? 0
  d[17] = n.advance.length
  d[18] = n.line
  d[19] = n.space
  d[25] = 1000000000
  d[31] = -1
  n.pos = new Int32Array(n.advance.length * 2)
  const result = layoutV2(d, Int32Array.from(n.advance), new Int32Array(0), new Int32Array(4), n.pos, 1)
  if (result < 0) throw Error('invalid text layout ' + result)
}

// Synchronous calls can borrow one small descriptor buffer per layer size.
// No output or word advances are pooled. An overlapping call allocates its own.
const scratch = new Array(33)
const empty = new Int32Array(0)
const frozenRecords = new WeakMap()

// Serialize computed styles once. The same bounded, pointer-free records go
// to the native ABI and the offline WebAssembly demo.
export function geometry(nodes, viewport, warnings) {
  const small = nodes.length < scratch.length
  const desc = (small && scratch[nodes.length]) || new Int32Array(nodes.length * words)
  if (small) scratch[nodes.length] = undefined
  const tracks = []
  let count = 0
  for (const n of nodes) count += n.advance?.length ?? 0
  const adv = count ? new Int32Array(count) : empty
  // Shared styles recur in lists and cards. Reuse the constant part of a
  // previous record only within this layer, never placement or track lists.
  const templates = nodes.length >= 32 ? new Map() : null
  let offset = 0
  for (const n of nodes) {
    const { s, pad, margin } = n
    const i = n.idx * words
    const simple = s.display !== 'grid' && !s['grid-column-start'] && !s['grid-column-end']
    if (simple) {
      const frozen = frozenRecords.get(s)
      const previous = templates?.get(s)
      const same =
        frozen &&
        frozen.parent === n.parent?.s &&
        frozen.tag === n.el.localName &&
        frozen.text === !!n.tokens
      if (
        same ||
        (previous &&
          previous.parent?.s === n.parent?.s &&
          previous.el.localName === n.el.localName &&
          !!previous.tokens === !!n.tokens)
      ) {
        if (same) desc.set(frozen.words, i)
        else {
          const start = previous.idx * words
          desc.copyWithin(i, start, start + words)
        }
        desc[i] = n.end
        // The first block may have a collapsed top margin.
        desc[i + 5] = margin[0]
        desc[i + 16] = offset
        desc[i + 17] = n.advance?.length ?? 0
        desc[i + 18] = n.line
        desc[i + 19] = n.space
        desc[i + 29] = tracks.length
        if (n.advance) {
          adv.set(n.advance, offset)
          offset += n.advance.length
        }
        continue
      }
      templates?.set(s, n)
    }
    const flex = s.display === 'flex'
    const column = flex && ['column', 'column-reverse'].includes(s['flex-direction'])
    const reverse = flex && ['row-reverse', 'column-reverse'].includes(s['flex-direction'])
    const row = flex && !column && (!s['flex-direction'] || s['flex-direction'] === 'row' || reverse)
    const wrapReverse = row && s['flex-wrap'] === 'wrap-reverse'
    const mode = n.tokens ? 3 : s.display === 'grid' ? 2 : row ? 1 : 0
    if (flex && !row && !column) warnings.add('unsupported flex-direction')
    if (column && s['flex-wrap'] && s['flex-wrap'] !== 'nowrap')
      warnings.add('unsupported column wrapping')
    if (s['flex-wrap'] && !['wrap', 'nowrap', 'wrap-reverse'].includes(s['flex-wrap']))
      warnings.add('unsupported flex-wrap')
    if (s['grid-row'] || s['grid-row-start'] || s['grid-row-end'])
      warnings.add('unsupported grid row placement')
    for (const [key, allowed] of alignmentProperties) {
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
      (!n.parent.s['flex-direction'] || ['row', 'row-reverse'].includes(n.parent.s['flex-direction']))
    const basis = item && s['flex-basis'] && s['flex-basis'] !== 'auto' ? s['flex-basis'] : s.width
    const calc = basis?.startsWith('calc(') && /^calc\(([\d.]+%)\s+([+-])\s+([\d.]+px)\)$/.exec(basis)
    const borderBox =
      s['box-sizing'] === 'border-box' || (!s['box-sizing'] && n.el.localName === 'button')
    desc[i] = n.end
    desc[i + 1] = mode
    const keyword = basis && intrinsic[basis]
    if (keyword && mode === 2) warnings.add('approximate intrinsic grid width')
    desc[i + 2] = keyword || length(calc ? calc[1] : basis, -1, warnings)
    const columnItem =
      n.parent?.s.display === 'flex' &&
      ['column', 'column-reverse'].includes(n.parent.s['flex-direction'])
    let height = s.height
    if (columnItem && s['flex-basis'] && s['flex-basis'] !== 'auto') {
      const value = s['flex-basis']
      if (value === '0%') {
        if (px(n.parent.s.height, -1) >= 0) height = '0'
      } else if (px(value, -1) >= 0) height = value
      else warnings.add('unsupported column flex-basis')
    }
    desc[i + 3] = px(height, -1)
    desc[i + 4] = length(s['max-width'], 16384, warnings)
    desc.set(margin, i + 5)
    desc.set(pad, i + 9)
    desc[i + 13] = px(s['column-gap'])
    // The optional placement pair precedes a nested grid's own tracks.
    const placement =
      n.parent?.s.display === 'grid' && (s['grid-column-start'] || s['grid-column-end'])
        ? placeColumn(s, desc[n.parent.idx * words + 14], tracks, warnings)
        : 0
    desc[i + 29] = tracks.length
    desc[i + 14] = mode === 2 ? appendTracks(s, 'grid-template-columns', tracks, warnings) : 1
    desc[i + 15] =
      mode === 3
        ? (textAlign[s['text-align']] ?? 0)
        : (alignment[oriented(s['align-items'], wrapReverse)] ?? 3)
    desc[i + 16] = offset
    desc[i + 17] = n.advance?.length ?? 0
    desc[i + 18] = n.line
    desc[i + 19] = n.space
    const left = s['margin-left'] === 'auto',
      right = s['margin-right'] === 'auto'
    desc[i + 20] = left ? (right ? 1 : 2) : right ? 3 : 0
    desc[i + 21] = distribution[oriented(s['justify-content'], reverse)] ?? 0
    desc[i + 22] = px(s['min-height'])
    desc[i + 23] =
      placement | +(mode === 0 && !flex) | (borderBox ? 0 : 2) | (s['flex-wrap'] === 'wrap' ? 4 : 0)
    if (mode === 2) {
      const definite = desc[i + 3] >= 0
      desc[i + 23] |= appendTracks(s, 'grid-template-rows', tracks, warnings, definite) << 11
      desc[i + 23] |= appendTracks(s, 'grid-auto-rows', tracks, warnings, definite) << 23
    }
    if (column) desc[i + 23] = (desc[i + 23] & ~4) | (1 << 21)
    if ((mode === 1 || column) && reverse) desc[i + 23] |= 1 << 19
    if (mode === 1 && wrapReverse) desc[i + 23] |= 4 | (1 << 20)
    if (s['margin-top'] === 'auto') desc[i + 23] |= 16
    if (s['margin-bottom'] === 'auto') desc[i + 23] |= 32
    desc[i + 23] |= ((distribution[oriented(s['align-content'], wrapReverse)] ?? -1) + 1) << 6
    if (n.parent?.s.display === 'grid') desc[i + 23] |= (((alignment[justify] ?? 3) + 1) % 4) << 9
    desc[i + 24] = length(s['min-width'], 0, warnings)
    desc[i + 25] = px(s['max-height'], 1000000000)
    desc[i + 26] = mode === 2 || flex ? px(s['row-gap']) : 0
    desc[i + 27] = factor(s['flex-grow'], 0, warnings)
    desc[i + 28] = factor(s['flex-shrink'], 100, warnings)
    desc[i + 30] = calc ? px(calc[3]) * (calc[2] === '-' ? -1 : 1) : 0
    desc[i + 31] =
      alignment[oriented(s['align-self'], n.parent?.s['flex-wrap'] === 'wrap-reverse' && !columnItem)] ??
      -1
    // Only the bounded tag-plan cache freezes styles. Skip warnings so
    // every unsupported feature is still surfaced in each new document.
    if (simple && !warnings.size && Object.isFrozen(s)) {
      const record = desc.slice(i, i + words)
      record[0] = record[16] = record[17] = record[18] = record[19] = record[29] = 0
      frozenRecords.set(s, { parent: n.parent?.s, tag: n.el.localName, text: !!n.tokens, words: record })
    }
    if (n.advance) {
      adv.set(n.advance, offset)
      offset += n.advance.length
    }
  }
  const boxes = new Int32Array(nodes.length * 4)
  const pos = count ? new Int32Array(count * 2) : empty
  const result = layoutV2(
    desc,
    adv,
    tracks.length ? Int32Array.from(tracks) : empty,
    boxes,
    pos,
    viewport,
  )
  if (result < 0) throw Error('invalid layout ' + result)
  for (const n of nodes) {
    if (!n.advance) continue
    const start = desc[n.idx * words + 16] * 2
    n.pos = pos.subarray(start, start + n.advance.length * 2)
  }
  if (small) scratch[nodes.length] = desc
  return boxes
}
