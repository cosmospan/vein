import { createCanvas } from '@napi-rs/canvas'
import { layout, paint, anchor, clean, hit } from './core.mjs'
import { stylesheet, px, color, width } from './style.mjs'

// One bounded staging surface per JS worker. Painting is synchronous, and
// putImageData copies the completed frame into each session's own canvas.
let staging
function surface(ctx, width, height) {
  if (width * height > 2097152) return ctx.createImageData(width, height)
  if (staging?.width !== width || staging.height !== height) staging = ctx.createImageData(width, height)
  return staging
}

// Group adjacent text and simple inline leaves before Blood breaks lines.
// Preserve styled fragments, including punctuation joined to the preceding word.
function inlineLeaf(n) {
  if (!n?.tokens?.length) return false
  if (n.el.nodeType === 3) return true
  const { s } = n
  return (
    (s.display === 'inline' ||
      (!s.display && /^(a|b|strong|span|em|i|small|code|abbr|label|time)$/.test(n.el.localName))) &&
    !s.width &&
    !s.height &&
    !s['anchor-name'] &&
    !s['background-color'] &&
    !n.pad.some(Boolean) &&
    !n.margin.some(Boolean)
  )
}
function appendInline(group, part, separated) {
  let first = group.advance.length,
    offset = 0
  if (first && !separated) {
    first--
    offset = group.advance[first]
    group.advance[first] += part.advance[0]
    group.advance.push(...part.advance.slice(1))
  } else group.advance.push(...part.advance)
  group.parts.push({ part, first, offset })
}
function fragments(group) {
  return group.parts.map(({ part, first, offset }) => {
    let left = Infinity,
      right = -Infinity
    const top = group.pos[first * 2 + 1]
    const pos = group.pos.slice(first * 2, (first + part.tokens.length) * 2)
    pos[0] += offset
    for (let k = 0; k < part.tokens.length; k++) {
      left = Math.min(left, pos[k * 2])
      right = Math.max(right, pos[k * 2] + part.advance[k])
    }
    const x = Math.floor(left / 64)
    part.box = [
      group.box[0] + x,
      group.box[1] + top,
      Math.ceil(right / 64) - x,
      pos.at(-1) - top + group.line,
    ]
    for (let k = 0; k < pos.length; k += 2) {
      pos[k] -= x * 64
      pos[k + 1] -= top
    }
    part.pos = pos
    part.commandEnd = group.commandEnd
    return part
  })
}

export function render(doc, W = 1280, H = 800, opened = new Set()) {
  if (![W, H].every((n) => Number.isInteger(n) && n > 0 && n <= 4096)) throw Error('bad viewport')
  const canvas = createCanvas(W, H),
    ctx = canvas.getContext('2d')
  const warnings = new Set(),
    style = stylesheet(doc, warnings)
  if (doc.querySelector('script')) warnings.add('scripts inert in vein')
  if (doc.querySelector('img,svg,iframe,video,canvas,link[rel=stylesheet]'))
    warnings.add('external styles and media not rendered')
  const anchors = new Map(),
    elements = new Map(),
    order = [],
    cmd = []
  let budget = 0,
    words = 0
  const fixed = []
  const fonts = new Map()
  let cachedWords = 0
  function fontData(font) {
    let data = fonts.get(font)
    if (!data) {
      ctx.font = font
      const m = ctx.measureText('Hg')
      data = {
        ascent: m.fontBoundingBoxAscent,
        descent: m.fontBoundingBoxDescent,
        space: Math.round(ctx.measureText(' ').width * 64),
        widths: new Map(),
      }
      fonts.set(font, data)
    }
    return data
  }
  function measure(font, data, tokens) {
    let selected = false
    return tokens.map((t) => {
      let width = data.widths.get(t)
      if (width === undefined) {
        if (!selected) {
          ctx.font = font
          selected = true
        }
        width = Math.round(ctx.measureText(t).width * 64)
        if (cachedWords < 4096) {
          data.widths.set(t, width)
          cachedWords++
        }
      }
      return width
    })
  }
  function visit(el, parent, nodes, depth, isRoot = false) {
    if (depth > 80 || ++budget > 4096) throw Error('layout tree budget exceeded')
    if (
      el.nodeType === 1 &&
      ((el.hasAttribute('popover') && !opened.has(el.id)) ||
        el.hidden ||
        el.hasAttribute('hidden') ||
        /^(script|style|template|noscript|head|link|meta|title)$/.test(el.localName))
    )
      return
    const s =
      el.nodeType === 1
        ? style(el, parent?.s)
        : Object.fromEntries(
            Object.entries(parent.s).filter(
              ([k]) =>
                k === 'color' || k.startsWith('font-') || ['text-align', 'line-height'].includes(k),
            ),
          )
    if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return
    if (s['clip-path'] === 'inset(50%)' || s.clip === 'rect(0 0 0 0)') return
    if (!isRoot && ['fixed', 'absolute'].includes(s.position)) {
      fixed.push([el, parent])
      return
    }
    const pad = ['top', 'right', 'bottom', 'left'].map((k) => px(s['padding-' + k]))
    const margin = ['top', 'right', 'bottom', 'left'].map((k) => px(s['margin-' + k]))
    const size = Math.max(1, Math.min(px(s['font-size'], 16), 256))
    const font =
      (s['font-weight'] || '400') + ' ' + size + 'px ' + (s['font-family'] || 'Times New Roman')
    const metrics = fontData(font)
    const { ascent, descent } = metrics
    const normal = Math.max(
      Math.ceil(ascent + descent),
      Math.round((s['font-family'] ? 1.2 : 1.125) * size),
    )
    const lh = s['line-height']
    const line = Math.max(
      1,
      Math.min(
        1024,
        /^[0-9.]+$/.test(lh) && Number.isFinite(+lh) ? Math.round(+lh * size) : px(lh, normal),
      ),
    )
    const baseline = Math.round((line + ascent - descent) / 2)
    const n = {
      el,
      s,
      parent: isRoot ? null : parent,
      pad,
      margin,
      font,
      line,
      baseline,
      idx: nodes.length,
    }
    nodes.push(n)
    const text = el.nodeType === 3 || !el.children.length
    if (text) {
      const value = clean(el.textContent)
      n.tokens = value ? value.split(' ') : []
      words += n.tokens.length
      if (words > 65536) throw Error('word budget exceeded')
      n.advance = measure(font, metrics, n.tokens)
      n.space = metrics.space
    } else {
      const flow = s.display !== 'grid' && s.display !== 'flex'
      let group,
        space = false
      for (const child of el.childNodes) {
        if (child.nodeType === 3 && !child.textContent.trim()) {
          space = true
          continue
        }
        if (child.nodeType !== 1 && child.nodeType !== 3) continue
        const start = nodes.length
        visit(child, n, nodes, depth + 1)
        if (nodes.length === start) continue
        const leaf = nodes[start]
        if (!flow || nodes.length !== start + 1 || !inlineLeaf(leaf)) {
          group = undefined
          space = false
          continue
        }
        if (!group || group.line !== leaf.line) {
          group = { ...leaf, el: doc.createTextNode(''), parts: [], advance: [] }
          nodes[start] = group
        } else nodes.pop()
        appendInline(group, leaf, space || /^[ \t\n\r\f]/.test(child.textContent))
        space = /[ \t\n\r\f]$/.test(child.textContent)
      }
    }
    n.end = nodes.length
  }
  function layer(el, parent) {
    const nodes = []
    visit(el, parent, nodes, 0, true)
    if (!nodes.length) return
    // A leading block margin can escape an unpadded body. Ignore empty
    // metadata wrappers without applying this to flex/grid containers.
    if (el === doc.body && !nodes[0].pad[0] && !nodes[0].s.display) {
      for (let i = 1; i < nodes.length; i = nodes[i].end) {
        const item = nodes[i]
        if (
          item.tokens?.length === 0 &&
          !item.s.height &&
          !item.pad.some(Boolean) &&
          !item.margin.some(Boolean)
        )
          continue
        item.margin[0] = Math.max(0, item.margin[0] - nodes[0].margin[0])
        break
      }
    }
    const desc = [],
      adv = []
    for (const n of nodes) {
      const { s, pad, margin } = n
      const mode = n.tokens
        ? 3
        : s.display === 'grid'
          ? 2
          : s.display === 'flex' && s['flex-direction'] !== 'column'
            ? 1
            : 0
      const cols = s['grid-template-columns']?.match(/^repeat\((\d+),1fr\)$/)?.[1] || 1
      const align =
        mode === 3
          ? { center: 1, right: 2 }[s['text-align']] || 0
          : ({ center: 1, 'flex-end': 2, stretch: 3 }[s['align-items']] ?? (mode === 0 ? 0 : 3))
      desc.push(
        n.end,
        mode,
        width(s.width),
        px(s.height, -1),
        px(s['max-width'], 16384),
        ...margin,
        ...pad,
        px(s.gap),
        +cols,
        align,
        adv.length,
        n.advance?.length ?? 0,
        n.line,
        n.space,
        +(s['margin-left'] === 'auto' && s['margin-right'] === 'auto'),
        { 'space-between': 1, center: 2, 'flex-end': 3 }[s['justify-content']] || 0,
        px(s['min-height']),
        +(mode === 0 && !s.gap && s.display !== 'flex'),
      )
      if (n.advance) adv.push(...n.advance)
    }
    const boxes = new Int32Array(nodes.length * 4),
      pos = new Int32Array(adv.length * 2)
    const root = nodes[0],
      s = root.s
    let avail = s.width?.endsWith('%')
      ? Math.round((W * parseFloat(s.width)) / 100)
      : px(s.width, W - root.margin[1] - root.margin[3])
    const result = layout(
      Int32Array.from(desc),
      Int32Array.from(adv),
      boxes,
      pos,
      Math.max(1, Math.min(avail, W)),
    )
    if (result < 0) throw Error('invalid layout ' + result)
    const inset = (v) => (v?.startsWith('-') ? -px(v.slice(1)) : px(v))
    boxes[0] = el === doc.body ? root.margin[3] : inset(s.left)
    boxes[1] = el === doc.body ? root.margin[0] : inset(s.top)
    const key = s['position-anchor']
    if (key) {
      const a = anchors.get(key)
      const m = s.top?.match(/^calc\(anchor\(bottom\)\s*\+\s*(\d+)px\)$/)
      if (
        !a ||
        (!m && s.top !== 'anchor(bottom)') ||
        !['anchor(right)', 'anchor(left)'].includes(s.right || s.left)
      )
        throw Error('unsupported or missing CSS anchor ' + key)
      if (
        anchor(
          Int32Array.from(a.box),
          boxes.subarray(0, 4),
          +(m?.[1] ?? 0),
          +(s.right === 'anchor(right)'),
        ) < 0
      )
        throw Error('invalid anchor geometry')
    }
    for (const n of nodes) {
      const { idx: i, parent: p, s, el } = n
      n.box = Array.from(boxes.subarray(i * 4, i * 4 + 4))
      if (p) {
        n.box[0] += p.box[0]
        n.box[1] += p.box[1]
      }
      if (el === doc.body) elements.set(el, n)
      if (s['anchor-name']) anchors.set(s['anchor-name'], n)
      const bg = color(s['background-color'])
      if (bg != null && n.box[2] > 0 && n.box[3] > 0)
        cmd.push(...n.box, px(s['border-radius']), bg, bg, 255)
      n.commandEnd = cmd.length
      n.pos = pos.subarray(desc[i * 24 + 16] * 2, (desc[i * 24 + 16] + desc[i * 24 + 17]) * 2)
      if (n.parts) order.push(...fragments(n))
      else order.push(n)
    }
  }
  layer(doc.body, { s: style(doc.documentElement) })
  for (const [el, parent] of fixed) layer(el, parent)
  const image = surface(ctx, W, H),
    bytes = image.data,
    data = new Uint32Array(bytes.buffer, bytes.byteOffset, W * H),
    damage = new Uint32Array(Math.ceil(W / 32) * Math.ceil(H / 32))
  const count = paint(
    data,
    Int32Array.from(cmd),
    new Int32Array(cmd.length + 5),
    damage,
    W,
    H,
    color(elements.get(doc.body)?.s['background-color']) ?? 0xffffff,
    1,
  )
  if (count < 0) throw Error('paint failed ' + count)
  ctx.putImageData(image, 0, 0)
  for (const n of order) {
    const bullet =
      n.el.localName === 'li' &&
      n.el.parentElement?.localName === 'ul' &&
      !n.s.display &&
      !n.s['list-style'] &&
      !n.s['list-style-type'] &&
      !n.parent?.s['list-style'] &&
      !n.parent?.s['list-style-type']
    if ((!bullet && !n.tokens?.length) || n.box[1] >= H || n.box[0] >= W) continue
    ctx.save()
    // Prevent text from bleeding through the opaque boxes of later layers.
    for (let i = n.commandEnd; i < cmd.length; i += 8) {
      const x = cmd[i],
        y = cmd[i + 1],
        w = cmd[i + 2],
        h = cmd[i + 3]
      if (x >= n.box[0] + n.box[2] || y >= n.box[1] + n.box[3] || x + w <= n.box[0] || y + h <= n.box[1])
        continue
      ctx.beginPath()
      ctx.rect(0, 0, W, H)
      ctx.roundRect(x, y, w, h, cmd[i + 4])
      ctx.clip('evenodd')
    }
    ctx.font = n.font
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = '#' + (color(n.s.color) ?? 0).toString(16).padStart(6, '0')
    if (bullet) ctx.fillText('•', n.box[0] - 16, n.box[1] + n.baseline)
    for (let j = 0; j < (n.tokens?.length ?? 0); j++) {
      const x = n.box[0] + n.pad[3] + n.pos[j * 2] / 64
      const y = n.box[1] + n.pad[0] + n.pos[j * 2 + 1] + n.baseline
      if (y - n.baseline >= H) break
      ctx.fillText(n.tokens[j], x, y)
      if (n.s['text-decoration'] === 'underline') ctx.fillRect(x, y + 1, n.advance[j] / 64, 1)
    }
    ctx.restore()
  }
  // Keep geometry for hit testing, release per-word paint and layout data.
  const targets = []
  for (const n of order) {
    const item = { el: n.el, box: n.box, idx: n.idx }
    if (n.el.nodeType === 1) elements.set(n.el, item)
    if (n.s['pointer-events'] !== 'none') targets.push(item)
  }
  return finishFrame(canvas, elements, targets, warnings, W, H)
}

// Isolate persistent callbacks from the renderer closure and its temporary arrays.
function finishFrame(canvas, elements, targets, warnings, W, H) {
  const bounds = new Int32Array(targets.length * 4)
  for (let i = 0; i < targets.length; i++) bounds.set(targets[i].box, 4 * i)
  return {
    canvas,
    elements,
    warnings: [...warnings],
    png: () => canvas.toBuffer('image/png', { compressionLevel: 1, filters: 8 }),
    front(el) {
      const n = elements.get(el)
      if (!n) return false
      const [l, t, w, h] = n.box,
        x = l + Math.floor(w / 2),
        y = t + Math.floor(h / 2)
      if (x < 0 || x >= W || y < 0 || y >= H) return false
      const top = targets[hit(bounds, x, y)]?.el
      return !!top && (el === top || el.contains(top))
    },
  }
}
