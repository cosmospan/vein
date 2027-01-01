import { createCanvas } from './canvas.mjs'
import { paint, anchor, clean, hit } from './core.mjs'
import { stylesheet, px, color } from './style.mjs'

import { geometry, positionText } from './geometry.mjs'
import { checkDimensions } from './viewport.mjs'

// One bounded staging surface per JS worker. Painting is synchronous, and
// putImageData copies the completed frame before the staging buffer is reused.
const pooledPixels = 2097152
let staging, measurement, selectedFont, reusable, pendingRelease
// Reuse only numeric metrics in Node. Browser fonts may change after load.
const metricsCache = typeof document === 'undefined' ? new Map() : null
function releaseOversizedImage() {
  pendingRelease = undefined
  if (staging && staging.width * staging.height > pooledPixels) staging = undefined
}
function surface(ctx, width, height) {
  if (width * height > pooledPixels) {
    if (typeof document !== 'undefined') return ctx.createImageData(width, height)
    // Native ImageData can outlive several collections. Share it within a
    // synchronous batch, then drop it without keeping the process alive.
    pendingRelease ??= setImmediate(releaseOversizedImage).unref()
  }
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
    part.clip = group.clip
    part.pos = pos
    part.commandEnd = group.commandEnd
    return part
  })
}

function intersect(box, clip) {
  if (!clip) return box
  const x = Math.max(box[0], clip[0]),
    y = Math.max(box[1], clip[1])
  return [
    x,
    y,
    Math.max(0, Math.min(box[0] + box[2], clip[0] + clip[2]) - x),
    Math.max(0, Math.min(box[1] + box[3], clip[1] + clip[3]) - y),
  ]
}

// Scan once per frame, including hidden and head content. Template
// descendants are inert even on DOM hosts that expose them as children.
function resources(doc, warnings) {
  const styles = []
  let script = false,
    media = false
  let el = doc.documentElement
  while (el) {
    const tag = el.localName
    if (tag === 'style') styles.push(el)
    else if (tag === 'script') script = true
    else if (
      /^(img|svg|iframe|video|canvas)$/.test(tag) ||
      (tag === 'link' && /(?:^|\s)stylesheet(?:$|\s)/i.test(el.getAttribute('rel')))
    )
      media = true
    if (tag !== 'template' && el.firstElementChild) el = el.firstElementChild
    else {
      while (el && !el.nextElementSibling) el = el.parentElement
      el = el?.nextElementSibling
    }
  }
  if (script) warnings.add('scripts inert in vein')
  if (media) warnings.add('external styles and media not rendered')
  return styles
}

function measurer() {
  const ctx = (measurement ??= createCanvas(1, 1).getContext('2d'))
  const fonts = new Map()
  let cachedWords = 0
  function useFont(font) {
    if (font !== selectedFont) {
      ctx.font = font
      selectedFont = font
    }
  }
  function fontData(font) {
    let data = fonts.get(font)
    if (!data) {
      let metrics = metricsCache?.get(font)
      if (!metrics) {
        useFont(font)
        const m = ctx.measureText('Hg')
        metrics = {
          ascent: m.fontBoundingBoxAscent,
          descent: m.fontBoundingBoxDescent,
          space: Math.round(ctx.measureText(' ').width * 64),
        }
        if (metricsCache && font.length <= 256) {
          if (metricsCache.size >= 32) metricsCache.delete(metricsCache.keys().next().value)
          metricsCache.set(font, metrics)
        }
      }
      data = { ...metrics, widths: new Map() }
      fonts.set(font, data)
    }
    return data
  }
  function measure(font, data, tokens) {
    return tokens.map((t) => {
      // Word keys are scoped to this document, never shared across sessions.
      let width = data.widths.get(t)
      if (width === undefined) {
        useFont(font)
        width = Math.round(ctx.measureText(t).width * 64)
        if (cachedWords < 4096) {
          data.widths.set(t, width)
          cachedWords++
        }
      }
      return width
    })
  }

  return (n, s) => {
    const size = Math.max(1, Math.min(px(s['font-size'], 16), 256))
    const font =
      (s['font-weight'] || '400') + ' ' + size + 'px ' + (s['font-family'] || 'Times New Roman')
    const metrics = fontData(font)
    const { ascent, descent } = metrics
    // Canvas exposes ascent and descent but omits the font's line gap.
    // Approximate hhea lineGap / unitsPerEm for the common metric-compatible
    // serif and sans faces. Keep the measured extents for other families.
    const family = (s['font-family'] || 'Times New Roman').split(',')[0].trim().replace(/["']/g, '')
    const gap = /^(?:Times New Roman|Liberation Serif)$/i.test(family)
      ? 87
      : /^(?:Arial|Liberation Sans)$/i.test(family)
        ? 67
        : 0
    const normal = Math.ceil(ascent + descent) + Math.round((gap * size) / 2048)
    const lh = s['line-height']
    const line = Math.max(
      1,
      Math.min(
        1024,
        /^[0-9.]+$/.test(lh) && Number.isFinite(+lh) ? Math.round(+lh * size) : px(lh, normal),
      ),
    )
    const baseline = Math.floor((line + ascent - descent) / 2)

    n.font = font
    n.line = line
    n.baseline = baseline
    if (n.tokens) {
      n.advance = measure(font, metrics, n.tokens)
      n.space = metrics.space
    }
  }
}

export function render(doc, W = 1280, H = 800, opened = new Set(), measurements) {
  return compose(doc, W, H, opened, measurements)
}

// A service screenshot needs no mutable session, hit targets or resize cache.
// The caller owns the target until encoding finishes.
export function drawSnapshot(doc, canvas) {
  return compose(doc, canvas.width, canvas.height, new Set(), undefined, canvas)
}

function compose(doc, W, H, opened, measurements, canvas) {
  checkDimensions(W, H)
  const warnings = new Set(),
    style = stylesheet(doc, warnings, W, H, resources(doc, warnings), true)
  const body = doc.body
  const anchors = new Map(),
    elements = new Map(),
    order = [],
    cmd = []
  let budget = 0,
    words = 0
  const fixed = []
  // A resize can reuse a previous leaf's metrics, never its line breaks or
  // coordinates. The session keeps one generation, keyed by live elements.
  let measureText,
    retained = 0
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
                k === 'color' ||
                k.startsWith('font-') ||
                ['text-align', 'line-height', 'pointer-events'].includes(k),
            ),
          )
    if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return
    if (s['clip-path'] === 'inset(50%)' || s.clip === 'rect(0 0 0 0)') return
    if (!isRoot && ['fixed', 'absolute'].includes(s.position)) {
      fixed.push([el, parent])
      return
    }
    const pad = [
      px(s['padding-top']),
      px(s['padding-right']),
      px(s['padding-bottom']),
      px(s['padding-left']),
    ]
    const margin = [
      px(s['margin-top']),
      px(s['margin-right']),
      px(s['margin-bottom']),
      px(s['margin-left']),
    ]
    // Preserve the combined height of symmetric fractional margins when
    // mapping CSS lengths to the integer Blood ABI. Round the leading edge
    // first and give the remaining pixel to the trailing edge.
    if (
      s['margin-top'] === s['margin-bottom'] &&
      s['margin-top']?.includes('.') &&
      px(s['margin-top'], -1) >= 0
    )
      margin[2] = Math.round(2 * Math.min(16384, parseFloat(s['margin-top']))) - margin[0]
    const n = {
      el,
      s,
      parent: isRoot ? null : parent,
      pad,
      margin,
      line: 1,
      idx: nodes.length,
    }
    nodes.push(n)
    // Flex and grid still establish a formatting context when empty.
    // Direct text becomes an anonymous item in these containers.
    const flow = s.display !== 'grid' && s.display !== 'flex'
    const text = el.nodeType === 3 || (flow && !el.firstElementChild)
    if (text) {
      const raw = el.textContent
      const cached = measurements?.previous?.get(el)
      const reuse =
        cached &&
        cached.raw === raw &&
        cached.size === s['font-size'] &&
        cached.family === s['font-family'] &&
        cached.weight === s['font-weight'] &&
        cached.height === s['line-height']
      const value = reuse ? undefined : clean(raw)
      n.tokens = reuse ? cached.tokens : value ? value.split(' ') : []
      words += n.tokens.length
      if (words > 65536) throw Error('word budget exceeded')
      if (reuse) {
        n.font = cached.font
        n.line = cached.line
        n.baseline = cached.baseline
        n.advance = cached.advance
        n.space = cached.space
      }
      // Fixed pixel dimensions determine both intrinsic and final sizes.
      // No advance can change these boxes. Delay line breaking until paint.
      // Inline fragments and flex bases still need their metrics up front.
      else if (
        metricsCache &&
        value.length <= 512 &&
        px(s.width, -1) >= 0 &&
        px(s.height, -1) >= 0 &&
        // A percentage minimum can exceed the single-record ABI width.
        !s['min-width']?.endsWith('%') &&
        n.parent?.s.display !== 'flex' &&
        el.localName !== 'li'
      ) {
        n.deferred = true
      } else if (value || el.localName === 'li') {
        measureText ??= measurer()
        measureText(n, s)
      }
      if (measurements && n.advance && raw.length <= 512 && (retained += raw.length) <= 65536) {
        const { tokens, advance, line, space, baseline, font } = n
        measurements.next ??= new WeakMap()
        measurements.next.set(
          el,
          reuse
            ? cached
            : {
                raw,
                size: s['font-size'],
                family: s['font-family'],
                weight: s['font-weight'],
                height: s['line-height'],
                tokens,
                advance,
                line,
                space,
                baseline,
                font,
              },
        )
      }
    } else {
      if (el.localName === 'li') {
        measureText ??= measurer()
        measureText(n, s)
      }
      let group,
        space = false
      for (const child of el.childNodes) {
        if (child.nodeType === 3 && /^[ \t\n\r\f]*$/.test(child.textContent)) {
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
    if (el === body && !nodes[0].pad[0] && !nodes[0].s.display) {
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
    const boxes = geometry(nodes, W, warnings)
    const root = nodes[0],
      s = root.s
    const inset = (v) => (v?.startsWith('-') ? -px(v.slice(1)) : px(v))
    const autoSpace = Math.max(0, W - boxes[2] - root.margin[1] - root.margin[3])
    const shift =
      s['margin-left'] === 'auto' ? Math.floor(autoSpace / (s['margin-right'] === 'auto' ? 2 : 1)) : 0
    boxes[0] = el === body ? root.margin[3] + shift : inset(s.left)
    boxes[1] = el === body ? root.margin[0] : inset(s.top)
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
      const at = i * 4
      n.box = [boxes[at], boxes[at + 1], boxes[at + 2], boxes[at + 3]]
      if (p) {
        n.box[0] += p.box[0]
        n.box[1] += p.box[1]
      }
      if (el === body) elements.set(el, n)
      if (s['anchor-name']) anchors.set(s['anchor-name'], n)
      const bg = color(s['background-color'])
      const visible = intersect(n.box, p?.clip)
      if (measurements?.fullPage && root.el === body && visible[2] && visible[3]) {
        H = Math.max(H, visible[1] + visible[3] + (el === body ? n.margin[2] : 0))
        if (H > 4096) throw Error('full page exceeds 4096 pixels in height')
      }
      const radius = Math.min(8192, px(s['border-radius']))
      n.clip = p?.clip
      if (s.overflow === 'hidden' || s.overflow === 'clip') {
        n.clip = visible
        if (radius) warnings.add('rounded overflow clip approximated')
      }
      if (
        bg != null &&
        visible[2] &&
        visible[3] &&
        visible[0] < W &&
        visible[1] < H &&
        visible[0] + visible[2] > 0 &&
        visible[1] + visible[3] > 0
      ) {
        if (radius && p?.clip) warnings.add('rounded overflow clip approximated')
        cmd.push(visible[0], visible[1], visible[2], Math.min(visible[3], 1000000), radius, bg, bg, 255)
      }
      n.commandEnd = cmd.length
      if (n.parts) order.push(...fragments(n))
      else order.push(n)
    }
  }
  layer(body, { s: style(doc.documentElement) })
  for (const [el, parent] of fixed) layer(el, parent)
  const background = color(elements.get(body)?.s['background-color']) ?? 0xffffff
  const targets = [],
    glyphs = []
  for (const n of order) {
    if (!canvas) {
      const item = { el: n.el, box: n.box, idx: n.idx, bounds: intersect(n.box, n.clip) }
      if (n.el.nodeType === 1) elements.set(n.el, item)
      if (n.s['pointer-events'] !== 'none') targets.push(item)
    }
    const bullet =
      n.el.localName === 'li' &&
      n.el.parentElement?.localName === 'ul' &&
      !n.s.display &&
      !n.s['list-style'] &&
      !n.s['list-style-type'] &&
      !n.parent?.s['list-style'] &&
      !n.parent?.s['list-style-type']
    if (
      (!bullet && !n.tokens?.length) ||
      n.box[1] >= H ||
      n.box[0] >= W ||
      (n.clip && (!n.clip[2] || !n.clip[3]))
    )
      continue
    // Blood returns words in nondecreasing line order. Match raster's
    // bottom-edge cutoff before retaining any large text runs. Keep full
    // geometry and session metrics so a later resize can expose more lines.
    let tokens = n.tokens,
      pos = n.pos
    const underline = n.s['text-decoration'] === 'underline'
    let advance = underline ? n.advance : undefined
    if (pos?.length && pos[pos.length - 1] + n.box[1] + n.pad[0] >= H) {
      let lo = 0,
        hi = tokens.length
      const limit = H - n.box[1] - n.pad[0]
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (pos[mid * 2 + 1] < limit) lo = mid + 1
        else hi = mid
      }
      if (!lo && !bullet) continue
      tokens = tokens.slice(0, lo)
      pos = pos.subarray(0, lo * 2)
      if (advance) advance = advance.slice(0, lo)
    }
    glyphs.push({
      box: n.box.slice(),
      clip: n.clip?.slice(),
      commandEnd: n.commandEnd,
      tokens,
      pos,
      deferred: n.deferred
        ? {
            'text-align': n.s['text-align'],
            'line-height': n.s['line-height'],
            'font-size': n.s['font-size'],
            'font-weight': n.s['font-weight'],
            'font-family': n.s['font-family'],
          }
        : undefined,
      font: n.font,
      pad: n.pad,
      baseline: n.baseline,
      advance,
      color: n.s.color,
      underline,
      bullet,
    })
  }
  if (canvas) return raster({ cmd, background, glyphs }, W, H, canvas)
  // A small view can otherwise pin an entire layer's word coordinates.
  // Only copy when the combined views cost at most half the backing store.
  let retainedBytes = 0,
    largest = 0
  for (const { pos } of glyphs)
    if (pos) {
      retainedBytes += pos.byteLength
      largest = Math.max(largest, pos.buffer.byteLength)
    }
  if (largest >= 65536 && largest >= 2 * retainedBytes) {
    for (const g of glyphs) if (g.pos?.buffer.byteLength === largest) g.pos = g.pos.slice()
  }
  return finishFrame({ cmd, background, glyphs }, elements, targets, warnings, W, H)
}

function raster({ cmd, background, glyphs }, W, H, canvas = createCanvas(W, H)) {
  const ctx = canvas.getContext('2d')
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
    background,
    1,
  )
  if (count < 0) throw Error('paint failed ' + count)
  ctx.putImageData(image, 0, 0)
  let measureText
  for (const n of glyphs) {
    if (n.deferred) {
      measureText ??= measurer()
      measureText(n, n.deferred)
      positionText(n, n.deferred['text-align'])
      n.deferred = undefined
    }
    ctx.save()
    if (n.clip) {
      ctx.beginPath()
      ctx.rect(...n.clip)
      ctx.clip()
    }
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
    ctx.fillStyle = '#' + (color(n.color) ?? 0).toString(16).padStart(6, '0')
    if (n.bullet) ctx.fillText('•', n.box[0] - 16, n.box[1] + n.baseline)
    for (let j = 0; j < (n.tokens?.length ?? 0); j++) {
      const x = n.box[0] + n.pad[3] + n.pos[j * 2] / 64
      const y = n.box[1] + n.pad[0] + n.pos[j * 2 + 1] + n.baseline
      if (y - n.baseline >= H) break
      ctx.fillText(n.tokens[j], x, y)
      if (n.underline) ctx.fillRect(x, y + 1, n.advance[j] / 64, 1)
    }
    ctx.restore()
  }
  return canvas
}

function encode(canvas) {
  return canvas.toBuffer('image/png', { compressionLevel: 1, filters: 8 })
}

function finishFrame(scene, elements, targets, warnings, W, H) {
  // The worker's single reusable canvas never points back to the frame
  // or DOM. Eviction leaves the immutable scene for a redraw.
  let canvas, token, compressed
  function capture() {
    if (!canvas) {
      if (token && reusable?.token === token) {
        canvas = reusable.canvas
        reusable = undefined
      } else canvas = raster(scene, W, H)
      compressed = undefined
      scene = null
    }
    return canvas
  }
  function png() {
    // A caller holding frame.canvas can change pixels at any time.
    if (canvas || typeof document !== 'undefined') return encode(capture())
    if (compressed) return Buffer.from(compressed)
    if (token && reusable?.token === token) {
      if (reusable.bytes) return Buffer.from(reusable.bytes)
      return encode(reusable.canvas)
    }
    const previous = reusable?.canvas
    reusable = undefined
    const sameSize = previous?.width === W && previous.height === H
    const surface = raster(scene, W, H, sameSize ? previous : undefined)
    const bytes = encode(surface)
    token ??= {}
    // Keep a private copy outside the shared Buffer pool. Every returned
    // buffer belongs to the caller, including the first one.
    if (W * H <= pooledPixels) {
      reusable = {
        token,
        canvas: surface,
        bytes: bytes.length <= 1048576 ? new Uint8Array(bytes) : undefined,
      }
    } else {
      // Previously each large frame retained its entire native canvas.
      // Keep up to 256 KiB of encoded data instead, or redraw on demand.
      if (bytes.length <= 262144) compressed = new Uint8Array(bytes)
      surface.width = 1
    }
    return bytes
  }
  let bounds
  return {
    get rasterized() {
      return !!canvas || !!token
    },
    get canvas() {
      return capture()
    },
    elements,
    warnings: [...warnings],
    png,
    front(el) {
      const n = elements.get(el)
      if (!n) return false
      const [l, t, w, h] = n.box,
        x = l + Math.floor(w / 2),
        y = t + Math.floor(h / 2)
      if (!w || !h || x < 0 || x >= W || y < 0 || y >= H) return false
      if (!bounds) {
        bounds = new Int32Array(targets.length * 4)
        for (let i = 0; i < targets.length; i++) bounds.set(targets[i].bounds, 4 * i)
      }
      const top = targets[hit(bounds, x, y)]?.el
      return !!top && (el === top || el.contains(top))
    },
  }
}
