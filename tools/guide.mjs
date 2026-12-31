import { parseHTML } from 'linkedom'
import { marked } from 'marked'
import { existsSync, readFileSync, mkdirSync, copyFileSync, writeFileSync, statSync } from 'node:fs'
import { posix } from 'node:path'

const repository = 'https://github.com/cosmospan/vein'
const read = (path) => readFileSync(path, 'utf8')

// Render only version-controlled Markdown at assembly time. Resolve links
// relative to each source file before combining the two documents.
function render(doc, markdown, root) {
  const part = doc.createElement('div')
  part.innerHTML = marked.parse(markdown)
  for (const a of part.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href')
    if (href.startsWith('https://vein.cosmospan.com/')) {
      a.href = href.slice('https://vein.cosmospan.com'.length)
      continue
    }
    if (href.startsWith('#') || href.startsWith('https://')) continue
    const [target, hash] = href.split('#')
    const file = posix.join(root, target)
    if (file.startsWith('../') || !existsSync(file)) throw Error('Broken guide link ' + href)
    const kind = statSync(file).isDirectory() ? 'tree' : 'blob'
    a.setAttribute('href', repository + '/' + kind + '/main/' + file + (hash ? '#' + hash : ''))
  }
  for (const img of part.querySelectorAll('img')) {
    if (img.getAttribute('src') !== 'docs/verification.png') throw Error('Unexpected guide image')
    img.setAttribute('src', '/docs/verification.png')
    img.setAttribute('width', '1920')
    img.setAttribute('height', '840')
  }
  for (const pre of part.querySelectorAll('pre')) {
    const code = pre.querySelector('code')
    const block = doc.createElement('div')
    block.className = 'terminal'
    const lang = code.className === 'language-json' ? 'JSON' : 'Shell'
    block.innerHTML =
      '<div class="file"><span>' +
      lang +
      '</span><button class="copy" aria-label="Copy ' +
      lang +
      ' example">Copy</button></div>'
    const command = doc.createElement('pre')
    command.className = 'command'
    command.tabIndex = 0
    command.textContent = code.textContent.trimEnd()
    block.append(command)
    pre.replaceWith(block)
  }
  return part.innerHTML
}

export function buildGuide(output, version) {
  const { document: doc } = parseHTML(read('site/index.html'))
  doc.title = 'Developer guide · Vein'
  doc.querySelector('link[rel=canonical]').href = 'https://vein.cosmospan.com/docs/'
  doc.querySelector('meta[property="og:title"]').content = doc.title
  for (const tag of doc.querySelectorAll('meta[name=description],meta[property="og:description"]'))
    tag.content =
      'Install Vein, verify a popover, extract fields, configure MCP and resume a crawl. Includes CLI and Node.js examples for Vein 0.2.'
  doc.querySelector('script[src="/flow.js"]').remove()
  doc.querySelector('script[src="/ui.js"]').setAttribute('src', '/guide.js')
  const css = doc.createElement('link')
  css.rel = 'stylesheet'
  css.href = '/guide.css'
  doc.head.append(css)
  doc.querySelector('nav a[href="/docs/"]').setAttribute('aria-current', 'page')
  for (const a of doc.querySelectorAll('header a[href^="#"],footer a[href^="#"]')) {
    if (a.getAttribute('href') !== '#top') a.setAttribute('href', '/' + a.getAttribute('href'))
  }
  doc.querySelector('nav a[href="/#docs"]').href = '#quickstart'
  for (const a of doc.querySelectorAll('[data-path]'))
    a.href = '#' + (a.dataset.path === 'node' ? 'node-api' : a.dataset.path)
  for (const a of doc.querySelectorAll('[data-jump]'))
    a.href = '#' + (a.dataset.jump === 'extract' ? 'field-extraction' : 'crawl-and-resume')
  const skip = doc.querySelector('.skip')
  skip.href = '#guide'
  skip.textContent = 'Skip to guide'
  const guide = read('docs/guide.md')
  const quickstart = read('README.md').match(/^## Verify your first click\n[\s\S]*?(?=^## )/m)?.[0]
  if (!quickstart) throw Error('Missing README quickstart')
  const main = doc.querySelector('main')
  main.className = 'wrap manual'
  main.innerHTML = `
    <aside>
      <details open class="contents"><summary>On this page</summary><div class="sections"></div></details>
    </aside>
    <article>
      <div class="eyebrow">Vein v${version}</div>
      <h1 id="guide">Developer <em>guide</em></h1>
      <p>Install Vein, verify a click, and inspect the resulting frame. The examples use Node.js 26 and the development build.</p>
    </article>`
  const groups = new Map([
    ['quickstart', 'Get started'],
    ['cli', 'Interfaces'],
    ['backends-and-troubleshooting', 'Reference'],
    ['build-and-test', 'Development'],
  ])
  const article = main.querySelector('article')
  const links = main.querySelector('.sections')
  const sections = [quickstart, ...guide.split(/(?=^## )/m).slice(1)]
  for (const [i, md] of sections.entries()) {
    const section = doc.createElement('section')
    section.innerHTML = render(doc, md, i === 0 ? '.' : 'docs')
    const h = section.querySelector('h2')
    const label = h.textContent
    const id = i === 0 ? 'quickstart' : label.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    if (doc.getElementById(id)) throw Error('Duplicate guide anchor ' + id)
    section.id = id
    const permalink = doc.createElement('a')
    permalink.href = '#' + id
    permalink.textContent = '#'
    permalink.setAttribute('aria-label', 'Link to ' + label)
    h.append(permalink)
    article.append(section)
    if (groups.has(id)) {
      const group = doc.createElement('b')
      group.textContent = groups.get(id)
      links.append(group)
    }
    const link = doc.createElement('a')
    link.href = '#' + id
    link.textContent = i === 0 ? 'Quickstart' : label
    links.append(link)
  }
  const dir = output + '/docs'
  mkdirSync(dir, { recursive: true })
  copyFileSync('docs/verification.png', dir + '/verification.png')
  writeFileSync(dir + '/index.html', doc.toString())
}
