;(() => {
  const c = document.querySelector('#flow'),
    ctx = c.getContext('2d'),
    button = document.querySelector('#motion')
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  let seed = 414
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const sin = Math.sin,
    cos = Math.cos
  const points = []
  // Branches follow cubic centerlines. Helical samples wrap the vessel and
  // carry the pulse out toward the tips. All coordinates are in artwork units.
  function vessel(path, radius, rows, steps, turns, phase, kind = 0) {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = path
    for (let i = 0; i < rows; i++) {
      const a = (i / rows) * 6.283,
        offset = random(),
        loose = random() < 0.14 ? 1 + random() * 0.66 : 1
      for (let j = 0; j < steps; j++) {
        const t = (j + offset) / steps,
          u = 1 - t
        const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3
        const y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3
        const dx = u * u * (x1 - x0) + 2 * t * u * (x2 - x1) + t * t * (x3 - x2),
          dy = u * u * (y1 - y0) + 2 * t * u * (y2 - y1) + t * t * (y3 - y2)
        const len = Math.hypot(dx, dy) || 1
        const angle = a + phase + t * turns + sin(t * 6 + phase) * 0.8
        const wide =
          radius *
          (kind
            ? (0.84 * u + 0.16) * Math.pow(u, 0.35)
            : (0.14 + 0.97 * Math.pow(sin(t * Math.PI), 0.63)) * (0.85 + 0.17 * cos(t * 7 + phase)))
        const r = wide * loose * (0.88 + 0.18 * sin(a * 3 + t * 8))
        const along = r * 0.24 * cos(angle)
        const s = r * sin(angle)
        const px = x + (-dy * s + dx * along) / len,
          py = y + (dx * s + dy * along) / len
        const z = 0.5 + 0.5 * cos(angle)
        const fade = kind ? Math.min(1, t * 10 + 0.14, u * 4) : Math.min(1, u * 9, t * 10 + 0.2)
        const size =
          (kind ? 0.68 : 1) * (0.83 + z * 0.9) * (0.86 + random() * 0.25) * (0.65 + fade * 0.35)
        points.push([
          px,
          py,
          size,
          Math.min(1, ((0.29 + z * 0.72) * fade) / loose),
          t,
          phase,
          z,
          (random() - 0.5) * 2,
        ])
      }
    }
  }
  // Two main arms with smaller, branching bundles of capillaries.
  vessel([349, 536, 284, 399, 279, 207, 112, 100], 54, 44, 103, 4.9, 0.7)
  vessel([349, 536, 451, 446, 390, 206, 648, 62], 67, 52, 125, -5.4, 2.3)
  vessel([438, 330, 486, 237, 584, 331, 718, 181], 30, 22, 82, 2.8, 2.7, 1)
  vessel([526, 284, 601, 260, 665, 322, 749, 268], 16, 13, 60, 3.7, 3, 1)
  vessel([491, 239, 584, 149, 625, 233, 711, 124], 17, 16, 58, 2, 2.5, 1)
  vessel([285, 366, 241, 269, 108, 337, 94, 206], 23, 17, 72, -4, 0.9, 1)
  vessel([226, 267, 208, 187, 242, 112, 151, 44], 19, 14, 62, 3, 1, 1)
  vessel([383, 453, 408, 365, 553, 434, 601, 342], 17, 12, 59, 4, 1, 1)
  vessel([317, 463, 268, 386, 180, 436, 136, 365], 13, 10, 52, 2, 2, 1)
  for (let i = 0; i < 1050; i++) {
    const p = points[Math.floor(random() * 12000)],
      a = random() * 6.283,
      r = 16 + random() * 90
    points.push([
      p[0] + r * cos(a),
      p[1] + r * sin(a),
      0.5 + random() * 0.97,
      0.07 + random() * 0.33,
      p[4],
      p[5],
      random(),
      random(),
    ])
  }
  const inks = ['#ff7f87', '#fa4758', '#ed1d43', '#d20b38', '#b20b33', '#89052c', '#660422']
  const batches = Array.from({ length: inks.length * 12 }, () => [])
  let scale,
    ox,
    oy,
    w,
    h,
    dpr,
    mouse = null,
    paused = reduce.matches,
    time = 0,
    prev = 0,
    raf = 0,
    visible = true
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.translate(ox, oy)
    ctx.scale(scale, scale)
    const wave = ((time * 0.27) % 1.46) - 0.22
    for (const p of points) {
      let [x, y, r, alpha, t, phase, z, noise] = p
      const pulse = Math.max(0, 1 - Math.abs(wave - t) / 0.112)
      const envelope = sin(t * 3.14)
      const bend = sin(t * 7 + phase + time * 1.26) * envelope
      x += bend * (8 + z * 5) + noise * 0.36
      y += envelope * cos(t * 5 + time * 0.98 + phase) * 6
      if (mouse) {
        const dx = x - mouse.x,
          dy = y - mouse.y,
          dist = dx * dx + dy * dy
        if (dist < 18000) {
          const weight = (1 - dist / 18000) ** 3
          x += dx * weight * 0.57
          y += dy * weight * 0.57
          r *= 1 + 0.51 * weight
        }
      }
      const ink = Math.max(0, Math.min(6, Math.floor(z * 5.9 + noise * 0.7 + 0.35 - pulse * 3)))
      r *= 1 + 0.5 * pulse
      const bucket = ink * 12 + Math.min(11, Math.floor(alpha * 12))
      batches[bucket].push(x, y, r)
    }
    for (let i = 0; i < batches.length; i++) {
      const list = batches[i]
      if (!list.length) continue
      ctx.beginPath()
      ctx.fillStyle = inks[Math.floor(i / 12)]
      ctx.globalAlpha = ((i % 12) + 0.5) / 12
      for (let k = 0; k < list.length; k += 3) {
        const x = list[k],
          y = list[k + 1],
          r = list[k + 2]
        ctx.moveTo(x + r, y)
        ctx.arc(x, y, r, 0, Math.PI * 2)
      }
      ctx.fill()
      list.length = 0
    }
    ctx.globalAlpha = 1
  }
  function resize() {
    w = c.clientWidth
    h = c.clientHeight
    dpr = Math.min(2, devicePixelRatio || 1)
    c.width = Math.round(w * dpr)
    c.height = Math.round(h * dpr)
    scale = Math.min(w / 760, h / 595)
    ox = (w - scale * 760) / 2
    oy = (h - scale * 595) / 2
    draw()
  }
  function tick(now) {
    if (!visible || paused || document.hidden) {
      raf = 0
      return
    }
    if (now - prev >= 33) {
      time += Math.min(66, now - prev) * 0.001
      prev = now
      draw()
    }
    raf = requestAnimationFrame(tick)
  }
  function play() {
    if (!raf && visible && !paused && !document.hidden) {
      prev = performance.now()
      raf = requestAnimationFrame(tick)
    }
  }
  function toggle(stop) {
    paused = stop
    mouse = null
    button.title = paused ? 'Play animation' : 'Pause animation'
    button.setAttribute('aria-label', button.title)
    button.innerHTML = paused
      ? '<svg width="13" height="13" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1L11 6 2 11Z" fill="currentColor"/></svg>'
      : '<svg width="13" height="13" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1v10m6-10v10" stroke="currentColor" stroke-width="2.2"/></svg>'
    play()
  }
  button.onclick = () => toggle(!paused)
  c.onpointermove = (e) => {
    if (!paused) mouse = { x: (e.offsetX - ox) / scale, y: (e.offsetY - oy) / scale }
  }
  c.onpointerleave = () => (mouse = null)
  reduce.onchange = () => toggle(reduce.matches)
  new ResizeObserver(resize).observe(c)
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    play()
  }).observe(c)
  document.addEventListener('visibilitychange', play)
  resize()
  toggle(paused)
})()
