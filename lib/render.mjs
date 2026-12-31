import { createCanvas, ImageData } from '@napi-rs/canvas'
import { layout, paint, anchor, clean, hit } from './core.mjs'
import { stylesheet, px, color, width } from './style.mjs'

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
    if (!isRoot && ['fixed', 'absolute'].includes(s.position)) {
      fixed.push([el, parent])
      return
    }
    const pad = ['top', 'right', 'bottom', 'left'].map((k) => px(s['padding-' + k]))
    const margin = ['top', 'right', 'bottom', 'left'].map((k) => px(s['margin-' + k]))
    const size = Math.max(1, Math.min(px(s['font-size'], 16), 256))
    const font = (s['font-weight'] || '400') + ' ' + size + 'px ' + (s['font-family'] || 'Arial')
    ctx.font = font
    const metrics = ctx.measureText('Hg')
    const ascent = metrics.fontBoundingBoxAscent,
      descent = metrics.fontBoundingBoxDescent
    const normal = Math.max(Math.ceil(ascent + descent), Math.round(1.2 * size))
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
      ctx.font = font
      n.advance = n.tokens.map((t) => Math.round(ctx.measureText(t).width * 64))
      n.space = Math.round(ctx.measureText(' ').width * 64)
    } else {
      for (const child of el.childNodes) {
        if (child.nodeType === 1 || (child.nodeType === 3 && child.textContent.trim()))
          visit(child, n, nodes, depth + 1)
      }
    }
    n.end = nodes.length
  }
  function layer(el, parent) {
    const nodes = []
    visit(el, parent, nodes, 0, true)
    if (!nodes.length) return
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
        n.tokens?.length ?? 0,
        n.line,
        n.space,
        +(s['margin-left'] === 'auto' && s['margin-right'] === 'auto'),
        { 'space-between': 1, center: 2, 'flex-end': 3 }[s['justify-content']] || 0,
        px(s['min-height']),
        0,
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
    boxes[0] = el === doc.body ? root.margin[3] : px(s.left)
    boxes[1] = el === doc.body ? root.margin[0] : px(s.top)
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
      if (el.nodeType === 1) elements.set(el, n)
      if (s['anchor-name']) anchors.set(s['anchor-name'], n)
      const bg = color(s['background-color'])
      if (bg != null && n.box[2] > 0 && n.box[3] > 0)
        cmd.push(...n.box, px(s['border-radius']), bg, bg, 255)
      n.commandEnd = cmd.length
      n.pos = pos.subarray(desc[i * 24 + 16] * 2, (desc[i * 24 + 16] + desc[i * 24 + 17]) * 2)
      order.push(n)
    }
  }
  layer(doc.body, null)
  for (const [el, parent] of fixed) layer(el, parent)
  const data = new Uint32Array(W * H),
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
  ctx.putImageData(new ImageData(new Uint8ClampedArray(data.buffer), W, H), 0, 0)
  for (const n of order) {
    if (!n.tokens?.length) continue
    ctx.save()
    // Prevent text from bleeding through the opaque boxes of later layers.
    for (let i = n.commandEnd; i < cmd.length; i += 8) {
      const [x, y, w, h] = cmd.slice(i, i + 4)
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
    for (let j = 0; j < n.tokens.length; j++)
      ctx.fillText(
        n.tokens[j],
        n.box[0] + n.pad[3] + n.pos[j * 2] / 64,
        n.box[1] + n.pad[0] + n.pos[j * 2 + 1] + n.baseline,
      )
    ctx.restore()
  }
  const targets = order.filter((n) => n.s['pointer-events'] !== 'none')
  const bounds = Int32Array.from(targets.flatMap((n) => n.box))
  return {
    canvas,
    elements,
    warnings: [...warnings],
    png: () => canvas.toBuffer('image/png'),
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
