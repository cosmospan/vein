// Orthographic engine layers. Each plate is drawn once at display resolution.
// The animation only composites the cached plates and draws the signal paths.
;(() => {
  const canvas = document.getElementById('flow')
  const g = canvas.getContext('2d')
  const motion = document.getElementById('motion')
  const stack = document.getElementById('stack-view')
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  const ink = '#ff3247'
  const W = 398,
    H = 258
  let seed = 147
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const line = (c, color, width, ...points) => {
    c.strokeStyle = color
    c.lineWidth = width
    c.beginPath()
    for (const [x, y] of points) c.lineTo(x, y)
    c.stroke()
  }
  function rect(c, x, y, w, h, r, fill, stroke, weight = 1) {
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (stroke) {
      c.lineWidth = weight
      c.strokeStyle = stroke
      c.stroke()
    }
  }
  function disk(c, x, y, r, color) {
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
  }
  function fade(c, colors, x = 0, y = 0, u = W, v = H) {
    const f = c.createLinearGradient(x, y, u, v)
    colors.forEach((s, i) => f.addColorStop(i / (colors.length - 1), s))
    return f
  }
  function landscape(c) {
    // Fine engraved contours, with each nearer ridge occluding the next.
    c.save()
    rect(c, 16, 39, 366, 135, 4, fade(c, ['#410313', '#f81337', '#ff7272'], 0, 38, 0, 142))
    c.clip()
    for (let i = 0; i < 8500; i++) {
      c.fillStyle = random() < 0.5 ? '#ffbfc126' : '#07080c20'
      c.fillRect(16 + random() * 366, 39 + random() * 135, 0.9, 0.85)
    }
    for (let i = 0; i < 160; i++)
      disk(c, 16 + random() * 366, 39 + random() * 56, random() * 0.67, '#ffd2d980')
    c.shadowColor = '#ff4865'
    c.shadowBlur = 35
    disk(c, 261, 89, 29, '#fff6eb')
    c.shadowBlur = 0
    function ridge(x, t) {
      const wave = (f) => Math.sin(x * f + t * 0.6)
      const peak = (o, s) => Math.exp(-(((x - o) / s) ** 2))
      return (
        111 +
        t * 12 -
        peak(105 + t * 8, 47) * 47 -
        peak(42, 16) * 17 -
        peak(352 - t * 4, 57) * 26 +
        wave(0.048) * 5 +
        wave(0.132) * 3 +
        wave(0.31) * 1.4 +
        wave(0.65) * 0.65
      )
    }
    for (let k = 0; k < 6; k++) {
      const path = new Path2D()
      path.moveTo(14, 181)
      for (let x = 14; x <= 384; x += 0.75) path.lineTo(x, ridge(x, k))
      path.lineTo(384, 181)
      c.fillStyle = ['#df1938', '#b00026', '#86061d', '#590119', '#360713', '#17070a'][k]
      c.fill(path)
      c.save()
      c.clip(path)
      for (let j = 0; j < 39; j++) {
        c.beginPath()
        for (let x = 14; x <= 384; x += 2) {
          const h = ridge(x, k + j * 0.036) + j * 1.54
          c.lineTo(x, h)
        }
        c.strokeStyle = k % 2 ? '#ff6474a6' : '#ff3850ad'
        c.lineWidth = 0.45
        c.stroke()
      }
      c.restore()
    }
    c.restore()
  }
  function plate(index) {
    const layer = document.createElement('canvas')
    layer.width = (W + 4) * 3
    layer.height = (H + 4) * 3
    const c = layer.getContext('2d')
    c.scale(3, 3)
    c.translate(2, 2)
    const top = index === 0
    const wire = index === 1
    const face = top
      ? ['#424449', '#202225', '#2b2c2f']
      : wire
        ? ['#641224f0', '#390817ee', '#78081be8']
        : ['#1b1e22', '#131519', '#242428']
    rect(
      c,
      0,
      0,
      W,
      H,
      11,
      fade(c, face),
      fade(c, wire ? ['#ff9baa', '#ff0024', '#ff3a50'] : ['#f5f6f8', '#57595e', '#9c9ea3']),
      1.4,
    )
    c.save()
    rect(c, 1, 1, W - 2, H - 2, 10)
    c.clip()
    if (!top) {
      for (let y = 6; y < H; y += 8)
        for (let x = 6; x < W; x += 8) disk(c, x, y, 0.56, wire ? '#ff6b776f' : '#9aabbb4a')
    }
    if (index === 2) {
      for (let row = 0; row < 16; row++) {
        let x = 23 + (row % 5) * 12
        for (let i = 0; i < 6; i++) {
          const len = 9 + random() * 49
          rect(c, x, 14 + row * 15, len, 5, 1, random() > 0.68 ? '#ff3d4d' : '#717880')
          x += len + 6
          if (x > 290) break
        }
      }
      for (let i = 0; i < 7; i++) rect(c, 335, 22 + i * 30, 37, 18, 2, '#292d31', '#858589')
    } else {
      for (let i = 0; i < 3; i++) disk(c, 18 + i * 10, 15, 2.65, i === 0 ? ink : '#b4b5b6')
      rect(c, 70, 9, 256, 12, 4, wire ? '#ff4d6122' : '#141618', wire ? ink : '#595c60', 0.65)
      for (let j = 0; j < 3; j++) rect(c, 361, 11 + j * 3, 16, 1, 0, wire ? ink : '#ccc')
      line(c, wire ? ink : '#6b6c6e', 0.7, [0, 29], [W, 29])
      if (top) {
        landscape(c)
        rect(c, 16, 191, 153, 10, 2, '#e7e5db')
        rect(c, 16, 211, 216, 5, 1.5, '#969995')
        rect(c, 16, 223, 181, 5, 1.5, '#737879')
        rect(c, 287, 193, 95, 37, 5, ink)
        line(c, '#181916', 2, [320, 211], [346, 211])
        line(c, '#181916', 2, [338, 203], [346, 211], [338, 219])
      } else {
        for (const [x, y, w, h] of [
          [16, 39, 366, 135],
          [16, 191, 168, 11],
          [16, 211, 218, 18],
          [287, 193, 95, 37],
        ]) {
          rect(c, x, y, w, h, 0, '#ff003d14', '#ff556b', 1)
          for (const u of [x, x + w])
            for (const v of [y, y + h]) rect(c, u - 2, v - 2, 4, 4, 0, '#ffd7e6')
        }
        line(c, ink, 0.7, [16, 39], [382, 174])
        line(c, ink, 0.7, [16, 174], [382, 39])
        for (let y = 180; y <= 250; y += 5)
          line(c, '#ff5467', 0.6, [266, y], [266 + (y % 10 ? 4 : 10), y])
      }
    }
    c.restore()
    return layer
  }

  const plates = [0, 1, 2].map(plate)
  let running = !reduce.matches,
    visible = true,
    handle,
    time = 0,
    prev = 0,
    depth = 1,
    goal = 1
  let px = 0,
    py = 0,
    targetX = 0,
    targetY = 0
  function draw() {
    const d = canvas.width / 740
    g.setTransform(d, 0, 0, d, 0, 0)
    g.clearRect(0, 0, 740, 630)
    const drift = Math.sin(time * 0.0013)
    const sx = 0.875,
      sy = 0.433
    const x = 78 + px,
      y = 242 + py + drift * 3 + (1 - depth) * 112
    const gap = 8 + (99 + 5 * drift) * depth
    const point = (u, v, k) => [x + sx * (u + v), y + sy * (v - u) + gap * k]
    const grid = (a, b) => line(g, '#b9afa024', 0.7, point(...a, 2), point(...b, 2))
    g.save()
    for (let i = -3; i <= 10; i++) {
      grid([i * 48, -158], [i * 48, 442])
      grid([-120, i * 48], [545, i * 48])
    }
    for (const [a, b] of [
      [0, 0],
      [W, 0],
      [0, H],
      [W, H],
      [W * 0.7, H],
    ]) {
      const [u, v] = point(a, b, 2)
      g.setLineDash([2, 5])
      line(g, '#a7a8aa6e', 1, [u, v + 48], [u, v - 2 * gap - 52])
      g.setLineDash([])
      line(g, '#adaead', 1, [u - 4, v + 27], [u + 4, v + 27])
      line(g, '#adaead', 1, [u, v + 23], [u, v + 31])
    }
    for (let i = 2; i >= 0; i--) {
      const [left, up] = point(0, 0, i)
      g.save()
      g.translate(left, up)
      g.transform(sx, -sy, sx, sy, 0, 0)
      g.shadowColor = i === 1 ? '#ff002ca0' : '#000000da'
      g.shadowBlur = (i === 1 ? 24 : 30) * d
      g.shadowOffsetY = 12 * d
      rect(g, -5, 5, W, H, 11, i === 1 ? '#ce0323' : '#0b0b0c')
      g.shadowColor = 'transparent'
      rect(
        g,
        -5,
        5,
        W,
        H,
        11,
        fade(g, i === 1 ? ['#ff4b60', '#b70021', '#ff6c72'] : ['#4d5054', '#18191a', '#76787b']),
        i === 1 ? ink : '#7d7d7e',
        0.8,
      )
      g.drawImage(plates[i], -2, -2, W + 4, H + 4)
      if (i === 1) {
        const scan = (time * 0.05 + 88) % (W + 25)
        if (scan < W - 6) {
          g.shadowColor = ink
          g.shadowBlur = 16 * d
          line(g, '#ffc5d0', 1.5, [scan, 35], [scan, H - 9])
        }
      }
      g.restore()
      if (i > 0)
        for (const [a, b] of [
          [0, 12],
          [12, H],
          [125, H],
          [257, H],
          [W - 12, H],
          [W, 145],
        ]) {
          const [u, v] = point(a, b, i)
          g.setLineDash([3, 5])
          line(g, '#ff456694', 0.9, [u, v], [u, v - gap])
          g.setLineDash([])
          disk(g, u, v, 2.1, ink)
          const step = (time * 0.00042 + a * 0.007 + b * 0.003) % 1
          disk(g, u, v - step * gap, 1.6, '#ffd3dd')
        }
    }
    g.restore()
  }
  function update(t) {
    handle = 0
    const dt = Math.min(50, t - prev)
    prev = t
    if (running) time += dt
    depth += (goal - depth) * 0.14
    px += (targetX - px) * 0.095
    py += (targetY - py) * 0.095
    if (Math.abs(goal - depth) < 0.001) depth = goal
    draw()
    if (running || depth !== goal) wake()
  }
  function wake() {
    if (!handle && visible && !document.hidden) handle = requestAnimationFrame(update)
  }
  function animate(value) {
    running = value
    motion.setAttribute('aria-label', value ? 'Pause animation' : 'Play animation')
    motion.dataset.playing = String(value)
    wake()
  }
  function resize() {
    const w = Math.round(Math.min(2, Math.max(1.5, window.devicePixelRatio)) * canvas.clientWidth)
    if (!w) return
    canvas.width = w
    canvas.height = Math.round((w * 630) / 740)
    draw()
  }
  canvas.addEventListener('pointermove', (e) => {
    if (!running || e.pointerType === 'touch') return
    const r = canvas.getBoundingClientRect()
    targetX = ((e.clientX - r.left) / r.width - 0.5) * 16
    targetY = ((e.clientY - r.top) / r.height - 0.5) * 20
  })
  canvas.addEventListener('pointerleave', () => {
    targetX = targetY = 0
  })
  stack.onclick = () => {
    goal = 1 - goal
    stack.setAttribute('aria-pressed', String(!goal))
    stack.querySelector('span').textContent = goal ? 'Stack layers' : 'Separate layers'
    if (reduce.matches || !running) {
      depth = goal
      draw()
    } else wake()
  }
  motion.onclick = () => animate(!running)
  reduce.onchange = () => animate(!reduce.matches)
  new ResizeObserver(resize).observe(canvas)
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    wake()
  }).observe(canvas)
  document.addEventListener('visibilitychange', wake)
  resize()
  animate(running)
})()
