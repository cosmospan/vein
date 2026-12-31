// Shared by the static guide and interactive homepage.
export function navigation(topics) {
  const byId = (id) => document.getElementById(id)
  for (const b of document.querySelectorAll('.copy')) {
    const target = b.closest('.terminal').querySelector('.command')
    new MutationObserver(() => {
      clearTimeout(b.timer)
      b.textContent = 'Copy'
      delete b.dataset.done
    }).observe(target, { childList: true })
    b.onclick = async () => {
      const cmd = target
      const value = cmd.textContent
      try {
        await navigator.clipboard.writeText(value)
        if (cmd.textContent !== value) return
        b.textContent = 'Copied'
      } catch {
        if (cmd.textContent !== value) return
        const range = document.createRange()
        range.selectNodeContents(cmd)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
        b.textContent = 'Selected'
      }
      b.dataset.done = 'true'
      clearTimeout(b.timer)
      b.timer = setTimeout(() => {
        b.textContent = 'Copy'
        delete b.dataset.done
      }, 1800)
    }
  }

  const toggle = document.querySelector('#nav-toggle')
  const nav = document.querySelector('#nav')
  function menu(open) {
    nav.classList.toggle('open', open)
    toggle.setAttribute('aria-expanded', String(open))
  }
  toggle.onclick = () => menu(!nav.classList.contains('open'))
  document.addEventListener('click', (e) => {
    if (!toggle.contains(e.target)) menu(false)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('open')) {
      menu(false)
      toggle.focus()
    }
  })
  const palette = byId('palette'),
    query = byId('query'),
    matches = byId('matches')
  function find() {
    matches.replaceChildren()
    const words = query.value.toLowerCase().trim().split(/\s+/)
    const results = topics.filter(([label, , , detail = '']) =>
      words.every((word) => (label + ' ' + detail).toLowerCase().includes(word)),
    )
    const exact = ([label]) => words.every((word) => label.toLowerCase().includes(word))
    for (const [label, section, action, detail] of results.sort(
      (a, b) => Number(exact(b)) - Number(exact(a)),
    )) {
      const item = document.createElement('a')
      item.href = section.startsWith('/') || section.startsWith('https:') ? section : '#' + section
      item.textContent = label
      if (detail && words[0] && !exact([label])) {
        const word = words.find((word) => !label.toLowerCase().includes(word))
        const index = detail.toLowerCase().indexOf(word)
        const start = detail.lastIndexOf(' ', Math.max(0, index - 32)) + 1
        const space = detail.indexOf(' ', index + word.length + 58)
        const end = space === -1 ? detail.length : space
        const excerpt = document.createElement('small')
        const match = document.createElement('mark')
        match.textContent = detail.slice(index, index + word.length)
        excerpt.append(
          start ? '…' : '',
          detail.slice(start, index),
          match,
          detail.slice(index + word.length, end),
          end < detail.length ? '…' : '',
        )
        item.append(excerpt)
      }
      item.onclick = () => {
        palette.close()
        action?.()
      }
      matches.append(item)
    }
    if (!matches.childElementCount) matches.textContent = 'No matches. Try “install” or “API”.'
    matches.scrollTop = 0
  }
  function search() {
    menu(false)
    query.value = ''
    find()
    palette.showModal()
    query.focus()
  }
  query.oninput = find
  byId('search').onclick = search
  if (/Mac|iPhone|iPad/.test(navigator.platform)) byId('search').querySelector('kbd').textContent = '⌘ K'
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      if (palette.open) palette.close()
      else search()
    }
  })
  palette.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      palette.close()
      return
    }
    if (e.key === 'Enter' && e.target === query) {
      e.preventDefault()
      matches.firstElementChild?.click()
    }
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      const options = [query, ...matches.children]
      const next = options.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)
      options[(next + options.length) % options.length].focus()
    }
  }
  palette.onclick = (e) => {
    if (e.target === palette) palette.close()
  }
}
