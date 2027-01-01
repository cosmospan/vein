// Source-DOM exports share the HTML5 parser and Blood's text normalization.
// No CSS, fonts, network subrequests or script evaluation are needed.
import { clean, backend } from './core.mjs'
import { asURL, scope, readSource, parseDoc, digest } from './source.mjs'

import { formats } from './formats.mjs'
const maxBytes = 4 * 1024 * 1024
const skip = /^(script|style|template|head|noscript|iframe|object|canvas|svg|title)$/
const block =
  /^(address|article|aside|blockquote|div|dl|dt|dd|fieldset|figure|figcaption|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tr|ul)$/
const tick = '\x60'
function requested(names) {
  if (
    !Array.isArray(names) ||
    !names.length ||
    names.length > formats.length ||
    new Set(names).size !== names.length ||
    Array.from(names).some((k) => !formats.includes(k))
  )
    throw Error('Choose distinct document formats from ' + formats.join(', '))
  return new Set(names)
}
function location(raw, base) {
  if (!raw || raw.length > 4096) return null
  try {
    const u = new URL(raw, base)
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.href.length > 4096) return null
    return u.href
  } catch {
    return null
  }
}
function escape(text) {
  return text.replace(/([\\\x60*_[\]<>#|~])/g, '\\$1').replace(/&/g, '&amp;')
}
function destination(raw, base) {
  const url = location(raw, base)
  // Preserve relative links for local files without disclosing absolute paths.
  const value =
    url ??
    (raw && raw.length <= 4096 && !/[:\\\u0000-\u001f]/.test(raw) && !raw.trim().startsWith('//')
      ? raw.trim()
      : '')
  return value
    .replace(/[<>()\s]/gu, (c) => encodeURIComponent(c).replace('(', '%28').replace(')', '%29'))
    .replace(/&/g, '&amp;')
}

function serialize(doc, source, names, opened) {
  const out = {}
  const warnings = new Set()
  const base = location(doc.querySelector('base[href]')?.getAttribute('href'), source) ?? source
  if (doc.querySelector('script')) warnings.add('scripts inert in vein')
  let remaining = maxBytes
  function spend(str) {
    if ((remaining -= Buffer.byteLength(str)) < 0) throw Error('document export budget exceeded')
    return str
  }
  if (names.has('metadata')) {
    const meta = (key) => doc.querySelector('meta[name="' + key + '"]')?.getAttribute('content') ?? null
    const canonical = doc.querySelector('link[rel~="canonical"]')?.getAttribute('href')
    out.metadata = {
      title: clean(doc.title ?? ''),
      language: doc.documentElement.getAttribute('lang'),
      description: meta('description'),
      author: meta('author'),
      canonical: location(canonical, base),
    }
    spend(JSON.stringify(out.metadata))
  }
  if (names.has('html')) {
    out.html = spend(doc.documentElement.outerHTML)
    warnings.add('HTML includes untrusted source markup')
  }
  if (names.has('links')) out.links = []
  if (names.has('tables')) out.tables = []
  const md = names.has('markdown'),
    plain = names.has('text')
  const text = [],
    markdown = []
  let newlines = 0
  let nodes = 0
  let literal = false
  function skipElement(el) {
    return (
      skip.test(el.localName) ||
      el.hasAttribute('hidden') ||
      (el.hasAttribute('popover') && !opened?.has(el.id))
    )
  }
  function words(node, depth = 0) {
    if (depth > 80) throw Error('document depth limit')
    if (node.nodeType === 3) return node.textContent
    if (node.nodeType !== 1 || skipElement(node)) return ''
    if (node.localName === 'img') return node.getAttribute('alt') ?? ''
    if (node.localName === 'br') return ' '
    let value = ''
    for (const child of node.childNodes) value += words(child, depth + 1)
    return value
  }
  function emit(value, markup = value) {
    if (literal) return
    if (plain && value) text.push(spend(value))
    if (!md || !markup) return
    if (markup === '\n' || markup === '\n\n') {
      newlines = Math.max(newlines, markup.length)
      return
    }
    if (newlines || !markdown.length) {
      if (!/^ +(1\.|-) $/.test(markup)) markup = markup.trimStart()
      if (!markup) return
      if (markdown.length) markdown.push(spend('\n'.repeat(newlines)))
      newlines = 0
    }
    markdown.push(spend(markup))
  }
  function walk(el, depth, listDepth = 0, table = null, row = null) {
    if (++nodes > 100000 || depth > 80) throw Error('document complexity limit')
    if (el.nodeType === 3) {
      const s = el.textContent.replace(/[ \t\n\r\f]+/g, ' ')
      emit(s, md ? escape(s) : '')
      return
    }
    if (el.nodeType !== 1 || skipElement(el)) return
    const tag = el.localName
    if (tag === 'br') return emit('\n', '  \n')
    if (tag === 'img') {
      const alt = el.getAttribute('alt') ?? ''
      return emit(alt, escape(alt))
    }
    if (tag === 'a' && el.hasAttribute('href') && out.links) {
      if (out.links.length >= 4096) throw Error('link limit exceeded')
      const href = el.getAttribute('href')
      const link = {
        label: clean(el.getAttribute('aria-label') ?? words(el)),
        href,
        url: location(href, base),
      }
      spend(JSON.stringify(link))
      out.links.push(link)
    }
    if (tag === 'table' && out.tables) {
      table = { caption: '', rows: [] }
      row = null
      out.tables.push(table)
    }
    if (table) {
      if (tag === 'caption') table.caption = spend(clean(words(el)))
      if (tag === 'tr') {
        row = []
        table.rows.push(row)
      }
      if (row && (tag === 'th' || tag === 'td')) row.push(spend(clean(words(el))))
    }
    if (block.test(tag)) emit('\n', tag === 'li' || tag === 'tr' ? '\n' : '\n\n')
    if (!literal && (plain || md) && (tag === 'pre' || (tag === 'code' && !el.firstElementChild))) {
      const value = words(el)
      let length = tag === 'pre' ? 3 : 1
      for (const part of value.matchAll(/\x60+/g)) length = Math.max(length, part[0].length + 1)
      const fence = tick.repeat(length)
      emit(
        value.replace(/\s+/g, ' '),
        tag === 'pre' ? fence + '\n' + value + '\n' + fence : fence + ' ' + value + ' ' + fence,
      )
      // A preformatted block can still contain links and structured data.
      if (out.links || out.tables) {
        literal = true
        for (const child of el.childNodes) walk(child, depth + 1, listDepth, table, row)
        literal = false
      }
      if (tag === 'pre') emit('\n', '\n\n')
      return
    }
    let before = '',
      after = ''
    if (/^h[1-6]$/.test(tag)) before = '#'.repeat(+tag[1]) + ' '
    if (tag === 'em' || tag === 'i') before = after = '*'
    if (tag === 'strong' || tag === 'b') before = after = '**'
    if (tag === 'a' && md) {
      const href = destination(el.getAttribute('href'), base)
      if (href) {
        before = '['
        after = '](' + href + ')'
      }
    }
    if (tag === 'li')
      before =
        '  '.repeat(Math.max(0, listDepth - 1)) + (el.parentElement?.localName === 'ol' ? '1. ' : '- ')
    if (tag === 'ol' || tag === 'ul') listDepth++
    if ((tag === 'td' || tag === 'th') && el.previousElementSibling) emit(' ', ' | ')
    emit('', before)
    for (const child of el.childNodes) walk(child, depth + 1, listDepth, table, row)
    emit('', after)
    if (block.test(tag)) emit('\n', tag === 'li' || tag === 'tr' ? '\n' : '\n\n')
  }
  if (plain || md || out.links || out.tables) walk(doc.body, 0)
  if (plain) out.text = text.join('').split(/\n+/).filter(Boolean).map(clean).filter(Boolean).join('\n')
  if (md) out.markdown = markdown.join('').trim()
  if (Buffer.byteLength(JSON.stringify(out)) > maxBytes) throw Error('document export budget exceeded')
  return { engine: 'vein', backend, source, mode: 'source-dom', warnings: [...warnings], data: out }
}

export function sessionDocument(session, names) {
  return {
    ...serialize(session.doc, session.source, requested(names), session.opened),
    snapshot: session.snapshot,
  }
}

export async function readDocument(source, names = ['text']) {
  const wanted = requested(names)
  const url = asURL(source)
  const html = await readSource(url, await scope(url))
  return { ...serialize(parseDoc(html, 100000), url.href, wanted), digest: digest(html) }
}
