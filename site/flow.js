// Project a continuous tube around a trefoil. Rings share a tangent frame,
// so the wire and shaded views use exactly the same geometry.
;(() => {
  const canvas = document.getElementById('flow')
  const ctx = canvas.getContext('2d')
  const pause = document.getElementById('motion')
  const wire = document.getElementById('stack-view')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const tau = Math.PI * 2
  const { sin, cos, hypot } = Math
  const path = (t) => [sin(t) + 2 * sin(2 * t), 2 * cos(2 * t) - cos(t), -sin(3 * t) * 1.12]
  const count = 510
  const rings = Array.from({ length: count }, (_, i) => {
    const t = (tau * i) / count
    const center = path(t)
    const dir = path(t + 0.0001).map((v, k) => v - center[k])
    const length = hypot(...dir)
    return { center, normal: dir.map((v) => v / length), t }
  })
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
  function draw() {
    const d = canvas.width / 680
    ctx.setTransform(d, 0, 0, d, 0, 0)
    ctx.clearRect(0, 0, 680, 580)
    const phi = -0.22 + 0.1 * sin(time * 0.00038) + px
    const theta = 0.11 + 0.11 * cos(time * 0.00042) + py
    const roll = 0.14 + 0.09 * sin(time * 0.0003)
    function project([x, y, z]) {
      const u = x * cos(phi) + z * sin(phi),
        w = z * cos(phi) - x * sin(phi)
      const v = y * cos(theta) - w * sin(theta)
      return [
        u * cos(roll) - v * sin(roll),
        v * cos(roll) + u * sin(roll),
        w * cos(theta) + y * sin(theta),
      ]
    }
    const slices = []
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity
    for (const ring of rings) {
      const [x, y, z] = project(ring.center)
      const [nx, ny, nz] = project(ring.normal)
      const r = 0.69 + 0.06 * cos(3 * ring.t - 0.65)
      minX = Math.min(minX, x - r)
      maxX = Math.max(maxX, x + r)
      minY = Math.min(minY, y - r)
      maxY = Math.max(maxY, y + r)
      slices.push({ x, y, z, nx, ny, nz, r, t: ring.t })
    }
    const scale = Math.min(604 / (maxX - minX), 510 / (maxY - minY))
    ctx.translate(340 - (scale * (minX + maxX)) / 2, 290 - (scale * (minY + maxY)) / 2)
    ctx.scale(scale, scale)
    slices.sort((a, b) => a.z - b.z)
    // Rear sections are occluded by the filled portion of nearer rings.
    for (const { x, y, z, nx, ny, nz, r, t } of slices) {
      const angle = Math.atan2(ny, nx)
      const side = hypot(nx, ny)
      const light = (sin(4 * t - time * 0.001) + 1) * 0.5
      const shade = Math.min(1, Math.max(0, 0.48 + z * 0.24 + ny * 0.11))
      const width = skeleton ? Math.max(0.007, r * Math.abs(nz)) : hypot(0.061, r * nz)
      ctx.beginPath()
      ctx.ellipse(x, y, width, r, angle, 0, tau)
      if (!skeleton) {
        const a = x + ny * r,
          b = y - nx * r
        const grad = ctx.createLinearGradient(a, b, 2 * x - a, 2 * y - b)
        const red = Math.round(121 + 134 * shade)
        const gloss = Math.round(30 + light * 47 + shade * 60)
        grad.addColorStop(0, '#83001c')
        grad.addColorStop(0.14, 'rgb(' + red + ',0,32)')
        grad.addColorStop(0.44, 'rgb(255,' + gloss + ',' + (gloss + 12) + ')')
        grad.addColorStop(0.72, 'rgb(' + (red + 26) + ',5,36)')
        grad.addColorStop(1, '#9c001d')
        ctx.fillStyle = grad
        ctx.fill()
        ctx.lineWidth = (0.46 + side * 0.52) / scale
        ctx.strokeStyle = 'rgba(255,242,236,' + (0.45 + 0.41 * shade) + ')'
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.082)'
        ctx.fill()
        ctx.lineWidth = 0.92 / scale
        ctx.strokeStyle = 'rgba(220,0,40,' + (0.34 + 0.49 * shade) + ')'
      }
      ctx.stroke()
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
