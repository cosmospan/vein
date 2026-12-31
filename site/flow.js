;(() => {
  const canvas = document.getElementById('flow')
  const ctx = canvas.getContext('2d')
  const pause = document.getElementById('motion')
  const wire = document.getElementById('stack-view')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const { sin, cos, PI, hypot } = Math
  let running = !reduced.matches,
    visible = true,
    skeleton = false
  let time = 0,
    previous = 0,
    handle
  let seed = 98765123
  function random() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  // A fixed seed keeps the fine capillaries in place across resizes and pauses.
  const veins = []
  const point = (x, y, s = 0) => ({ x, y, s })
  function branch(points, w, depth, z) {
    veins.push({ points, w, z })
    if (depth > 4) return
    let side = random() < 0.5 ? -1 : 1
    for (let i = 2 + Math.floor(random() * 4); i < points.length - 3; i += Math.ceil(random() * 5) + 2) {
      const p = points[i],
        q = points[i + 1]
      const angle = Math.atan2(q.y - p.y, q.x - p.x)
      const remaining = (points.length - i) * 4
      const size = Math.min(depth === 0 ? 102 : 63, remaining * (0.32 + random() * 0.87))
      const len = size * (0.5 + random() * 0.66)
      if (len > 14)
        tributary(
          p,
          angle,
          side,
          len,
          w * (0.32 + random() * 0.24) * (1 - (0.6 * i) / points.length),
          depth + 1,
          z + random() - 0.5,
        )
      side *= -1
    }
  }
  function tributary(p, angle, side, len, w, depth, z) {
    let heading = angle + side * (0.24 + 0.5 * random())
    const bend = side * (random() - 0.24) * 1.5
    const pts = [p]
    let x = p.x,
      y = p.y
    const phase = random() * 6
    for (let j = 1; j < len / 4; j++) {
      heading += ((bend + sin(phase + j * 0.35) * 0.85) * 4) / len + (random() - 0.5) * 0.35
      x += cos(heading) * 4
      y += sin(heading) * 4
      if (((x - 340) / 310) ** 2 + ((y - 285) / 266) ** 2 > 1) break
      pts.push(point(x, y, p.s + 4 * j))
    }
    if (pts.length > 1) branch(pts, w, depth, z)
  }
  // Sample the main curves in roughly four-unit steps. The cumulative
  // distance s lets the color sweep split at every junction without restarting.
  function vessel(start, coords, w, z) {
    const pts = [start]
    let p = start
    for (const [a, b, c, d, e, f] of coords) {
      const n = Math.round((hypot(a - p.x, b - p.y) + hypot(c - a, d - b) + hypot(e - c, f - d)) / 4)
      for (let j = 1; j <= n; j++) {
        const t = j / n,
          r = 1 - t
        const x = r ** 3 * p.x + 3 * r * r * t * a + 3 * r * t * t * c + t ** 3 * e
        const y = r ** 3 * p.y + 3 * r * r * t * b + 3 * r * t * t * d + t ** 3 * f
        const prev = pts.at(-1)
        pts.push(point(x, y, prev.s + hypot(x - prev.x, y - prev.y)))
      }
      p = pts.at(-1)
    }
    branch(pts, w, 0, z)
    return (f) => pts[Math.round((pts.length - 1) * f)]
  }
  const main = vessel(
    point(141, 479),
    [
      [232, 430, 174, 344, 331, 300],
      [439, 270, 373, 155, 505, 91],
    ],
    13,
    0,
  )
  const left = vessel(
    main(0.41),
    [
      [289, 265, 209, 246, 217, 180],
      [226, 113, 173, 148, 170, 84],
    ],
    8,
    0.2,
  )
  const right = vessel(main(0.56), [[454, 249, 498, 376, 602, 302]], 8.4, 0.5)
  vessel(left(0.47), [[202, 181, 118, 263, 72, 201]], 4, 0.6)
  vessel(main(0.26), [[206, 339, 114, 368, 54, 271]], 5, 0.7)
  vessel(
    main(0.59),
    [
      [390, 187, 295, 221, 303, 140],
      [309, 79, 347, 89, 327, 30],
    ],
    6,
    -0.2,
  )
  vessel(main(0.77), [[451, 149, 529, 244, 599, 171]], 4, -0.4)
  vessel(right(0.26), [[495, 346, 430, 418, 561, 443]], 5, 0.2)
  vessel(right(0.62), [[526, 278, 581, 248, 639, 281]], 3.5, 0.1)
  const lower = vessel(main(0.33), [[336, 319, 365, 436, 301, 532]], 7, -0.7)
  vessel(main(0.13), [[239, 404, 232, 478, 305, 494]], 3, 0.65)
  vessel(main(0.72), [[400, 148, 370, 114, 428, 48]], 3, 0.65)
  // Smaller vessels at the base feed into the main diagonal.
  vessel(main(0.12), [[189, 474, 109, 502, 62, 359]], 8, 0.1)
  vessel(main(0.08), [[157, 477, 118, 402, 57, 410]], 2.5, 0.2)
  vessel(main(0.19), [[197, 472, 209, 504, 269, 532]], 6, -0.1)
  vessel(lower(0.42), [[411, 402, 360, 477, 470, 518]], 4.3, 0.3)
  // Project each nearby grid point onto the centerline. Keep the strongest
  // contribution at forks so intersecting vessels share a single dot.
  function matrix(pitch) {
    const cells = new Map()
    const columns = Math.ceil(680 / pitch)
    for (const { points, w, z } of veins) {
      for (let i = 0; i < points.length - 1; i++) {
        const p = points[i],
          q = points[i + 1],
          dx = q.x - p.x,
          dy = q.y - p.y
        const width =
          w *
          (1 - i / (points.length - 1)) ** 0.92 *
          (points[0].s === 0 ? Math.min(1, 0.18 + i / 17) : 1)
        const radius = 1.42 * width + pitch * 0.27
        const reach = radius + pitch / 2
        const x0 = Math.ceil((Math.min(p.x, q.x) - reach) / pitch),
          x1 = Math.floor((Math.max(p.x, q.x) + reach) / pitch)
        const y0 = Math.ceil((Math.min(p.y, q.y) - reach) / pitch),
          y1 = Math.floor((Math.max(p.y, q.y) + reach) / pitch)
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const a = x * pitch - p.x,
              b = y * pitch - p.y
            const t = Math.max(0, Math.min(1, (a * dx + b * dy) / (dx * dx + dy * dy)))
            const d = hypot(a - t * dx, b - t * dy)
            const coverage = Math.min(1, 0.5 + (radius - d) / pitch)
            const value = coverage * (0.36 + 0.64 * Math.min(1, width / 3))
            const k = y * columns + x
            if (value > 0.12 && value > (cells.get(k)?.value ?? 0))
              cells.set(k, { x: x * pitch, y: y * pitch, value, s: p.s + t * (q.s - p.s), z })
          }
        }
      }
    }
    // Cache the dot geometry in distance bands. Only the ink changes over time.
    const bands = new Map()
    for (const { x, y, value, s, z } of cells.values()) {
      const distance = Math.round(s / 5) * 5
      if (!bands.has(distance)) bands.set(distance, new Path2D())
      const path = bands.get(distance)
      const r = pitch * 0.44 * value ** 0.68 * (1 + z * 0.04)
      path.moveTo(x + r, y)
      path.arc(x, y, r, 0, 2 * PI)
    }
    return bands
  }
  const lines = new Path2D()
  for (const { points } of veins) {
    lines.moveTo(points[0].x, points[0].y)
    for (const p of points) lines.lineTo(p.x, p.y)
  }
  let spacing, bands
  function draw() {
    const scale = canvas.width / 680
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, 680, 580)
    const phase = time * 0.00083
    const ink = (s) => 'rgb(' + Math.round(191 + 46 * cos(s * 0.014 - phase)) + ',0,38)'
    if (skeleton) {
      const gradient = ctx.createLinearGradient(135, 480, 510, 90)
      for (let i = 0; i <= 12; i++) gradient.addColorStop(i / 12, ink(i * 46))
      ctx.strokeStyle = gradient
      ctx.lineWidth = 0.94
      ctx.stroke(lines)
      return
    }
    for (const [distance, dots] of bands) {
      ctx.fillStyle = ink(distance)
      ctx.fill(dots)
    }
  }
  function schedule() {
    if (!handle && running && visible && !document.hidden)
      handle = requestAnimationFrame((t) => {
        handle = 0
        if (!running || !visible || document.hidden) return
        if (t - previous >= 50) {
          time += Math.min(85, t - previous)
          previous = t
          draw()
        }
        schedule()
      })
  }
  function play(value) {
    running = value
    pause.setAttribute('aria-label', value ? 'Pause animation' : 'Play animation')
    pause.title = pause.getAttribute('aria-label')
    pause.dataset.playing = String(value)
    schedule()
  }
  let renderedWidth
  function resize() {
    const w = Math.round(canvas.clientWidth * 2)
    if (!w || renderedWidth === w) return
    renderedWidth = w
    const pitch = canvas.clientWidth < 385 ? 6 : 5.25
    if (spacing !== pitch) {
      bands = matrix(pitch)
      spacing = pitch
    }
    canvas.width = w
    canvas.height = Math.round((w * 580) / 680)
    draw()
  }
  pause.onclick = () => play(!running)
  wire.onclick = () => {
    skeleton = !skeleton
    wire.setAttribute('aria-pressed', String(skeleton))
    draw()
  }
  new ResizeObserver(resize).observe(canvas)
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    schedule()
  }).observe(canvas)
  document.addEventListener('visibilitychange', schedule)
  reduced.onchange = () => play(!reduced.matches)
  resize()
  play(running)
})()
