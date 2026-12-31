const snippets = {
  act: [
    'node cli.mjs run examples/directory.html \\\n  --job examples/job.json --out frame.png',
    {
      action: {
        dispatched: true,
        status: 'verified',
        trigger: [1004, 172, 156, 44],
        observed: [896, 224, 264, 146],
      },
    },
  ],
  extract: [
    'node cli.mjs extract examples/directory.html \\\n  --job examples/fields.json',
    {
      data: { heading: 'Package index', names: ['Viewport', 'Waypoint', 'Ledger', 'Palette'] },
      complete: true,
    },
  ],
  crawl: [
    'node cli.mjs crawl examples/directory.html \\\n  --job examples/fields.json',
    { finished: true, complete: true, skipped: { duplicate: 1, scope: 0, depth: 0, limit: 0 } },
  ],
}
const list = document.querySelectorAll('[data-example]')
for (const b of list)
  b.onclick = () => {
    for (const other of list) other.setAttribute('aria-pressed', String(b === other))
    const [cmd, data] = snippets[b.dataset.example]
    document.querySelector('#example .command').textContent = cmd
    document.querySelector('#output').textContent = JSON.stringify(data, null, 2).replace(
      /\[([^\]]+)\]/g,
      (_, s) => '[' + s.trim().replace(/,\s+/g, ', ') + ']',
    )
  }
list[0].click()
for (const b of document.querySelectorAll('.copy')) {
  b.onclick = async () => {
    const cmd = b.closest('.terminal').querySelector('.command')
    try {
      await navigator.clipboard.writeText(cmd.textContent)
      b.textContent = 'Copied'
    } catch {
      const range = document.createRange()
      range.selectNodeContents(cmd)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      b.textContent = 'Selected'
    }
    setTimeout(() => (b.textContent = 'Copy'), 1800)
  }
}
