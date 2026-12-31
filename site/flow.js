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
    handle,
    px = 0,
    py = 0,
    tx = 0,
    ty = 0
  let seed = 98765123
  function random() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  // A fixed seed keeps the fine capillaries in place across resizes and pauses.
  const veins = []
  const point = (x, y, s = 0) => ({ x, y, s })
  function branch(points, w, depth, z) {
    veins.push({ points, w, z, primary: depth === 0 })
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
  // distance s lets one pulse split at every junction without restarting.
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
  veins.sort((a, b) => a.w - b.w)
  // A junction belongs to both paths. Update it once per frame, keeping
  // branches connected even during pointer movement.
  const vertices = new Set()
  for (const vein of veins) for (const p of vein.points) vertices.add(p)
  for (const p of vertices) {
    const { x, y } = p
    p.dx = 8 * sin(y * 0.041 + x * 0.012) + 1.65 * sin(x * 0.095 + y * 0.081)
    p.dy = 7 * sin(x * 0.039 - y * 0.014) + 1.3 * sin(x * 0.076 - y * 0.13)
    p.depth = sin(x * 0.019 + y * 0.011)
  }
  function glint(p, q, u, r) {
    const x = p.X + (q.X - p.X) * u,
      y = p.Y + (q.Y - p.Y) * u
    const size = r * 6
    const glow = ctx.createRadialGradient(x, y, 0, x, y, size)
    glow.addColorStop(0, '#ff4146')
    glow.addColorStop(0.3, '#ff263966')
    glow.addColorStop(1, '#ff103700')
    ctx.fillStyle = glow
    ctx.fillRect(x - size, y - size, size * 2, size * 2)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 2 * PI)
    ctx.fillStyle = '#fff5e8'
    ctx.fill()
  }
  function draw() {
    const scale = canvas.width / 680
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, 680, 580)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const t = time * 0.001
    const front = t * 146 + 211
    for (const p of vertices) {
      p.X = p.x + p.dx + px * p.depth * 20 + sin(p.y * 0.014 + t) * 3
      p.Y = p.y + p.dy + py * p.depth * 18 + cos(p.x * 0.012 + t) * 4
    }
    for (const { points, w, primary, z } of veins) {
      const n = points.length - 1
      const step = w > 1.6 ? 2 : n
      const color = 195 + Math.round(z * 47)
      for (let j = 0; j < n; j += step) {
        const p = points[j]
        const distance = p.s - front
        const offset = distance - Math.round(distance / 370) * 370
        const beat = Math.exp(-(offset * offset) / 1089)
        const width = w * (1 - j / n) ** 1.15 * (points[0].s === 0 ? 0.12 + Math.min(0.88, j / 17) : 1)
        ctx.lineWidth = skeleton ? 0.74 : Math.max(0.54, width * 0.78 * (1 + 0.21 * beat))
        ctx.strokeStyle = skeleton
          ? '#bd002b99'
          : 'rgba(' +
            Math.round(color + beat * 72) +
            ',' +
            Math.floor(beat * 36) +
            ',37,' +
            Math.min(0.99, 0.29 + width * 0.29) +
            ')'
        ctx.beginPath()
        ctx.moveTo(p.X, p.Y)
        for (let i = j + 1; i <= Math.min(j + step, n); i++) ctx.lineTo(points[i].X, points[i].Y)
        ctx.stroke()
      }
      if (w > 1.2 && !skeleton) {
        ctx.strokeStyle = 'rgba(255,127,137,.63)'
        ctx.beginPath()
        ctx.moveTo(points[0].X, points[0].Y)
        for (let i = 1; i <= n; i++) ctx.lineTo(points[i].X, points[i].Y)
        ctx.lineWidth = 0.51
        ctx.stroke()
        if (primary) {
          for (let i = 1; i <= n; i++) {
            const p = points[i - 1],
              q = points[i]
            const phase = (((front - p.s) % 370) + 370) % 370
            if (phase < q.s - p.s) glint(p, q, phase / (q.s - p.s), 0.8 + 2.6 * (1 - i / n) ** 0.55)
          }
        }
      }
    }
  }
  function schedule() {
    if (!handle && running && visible && !document.hidden)
      handle = requestAnimationFrame((t) => {
        handle = 0
        if (!running || !visible || document.hidden) return
        if (t - previous >= 40) {
          time += Math.min(55, t - previous)
          previous = t
          px += (tx - px) * 0.1
          py += (ty - py) * 0.1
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
    const w = Math.round(canvas.clientWidth * Math.min(2, Math.max(1.5, devicePixelRatio)))
    if (!w || renderedWidth === w) return
    renderedWidth = w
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
  canvas.onpointermove = (e) => {
    if (!running || e.pointerType === 'touch') return
    const box = canvas.getBoundingClientRect()
    tx = 0.64 * ((e.clientX - box.left) / box.width - 0.5)
    ty = 0.62 * ((e.clientY - box.top) / box.height - 0.5)
  }
  canvas.onpointerleave = () => {
    tx = ty = 0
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
