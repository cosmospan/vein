import { admit, backend } from './core.mjs'
import { digest, asURL, scope, readSource, select, staticPage } from './session.mjs'
import { open, readFile, rename, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

async function save(path, state) {
  const temp = path + '.' + randomUUID() + '.tmp'
  const f = await open(temp, 'wx', 0o600)
  try {
    try {
      await f.writeFile(JSON.stringify(state))
      await f.sync()
    } finally {
      await f.close()
    }
    await rename(temp, path)
  } catch (e) {
    await unlink(temp).catch(() => {})
    throw e
  }
}
export async function crawl(
  source,
  schema,
  { checkpoint, resume = false, pages = 10, depth = 3, batch = 1000, link = 'a[href]' } = {},
) {
  const start = asURL(source),
    guard = await scope(start)
  if (
    ![pages, depth, batch].every((x) => Number.isInteger(x) && x >= 0 && x <= 1000) ||
    !pages ||
    !batch
  )
    throw Error('invalid crawl budget')
  if (resume && !checkpoint) throw Error('resume requires a checkpoint')
  const config = digest(JSON.stringify({ version: 1, source: start.href, schema, pages, depth, link }))
  let state = {
    config,
    queue: [{ url: start.href, depth: 0 }],
    records: [],
    failures: [],
    skipped: { duplicate: 0, scope: 0, depth: 0, limit: 0 },
  }
  if (checkpoint) {
    if (resume) {
      state = JSON.parse(await readFile(checkpoint, 'utf8'))
      if (state.config !== config) throw Error('checkpoint configuration mismatch')
    } else {
      const f = await open(checkpoint, 'wx', 0o600)
      try {
        await f.writeFile(JSON.stringify(state))
        await f.sync()
      } finally {
        await f.close()
      }
    }
  }
  const done = () => state.records.length + state.failures.length
  const seen = [...state.queue, ...state.records, ...state.failures].map((x) => x.url ?? x.source)
  if (seen.length > pages || seen.length !== new Set(seen).size) throw Error('invalid checkpoint')
  let packed = Buffer.from(seen.join('\0') + '\0')
  let consumed = 0
  while (state.queue.length && consumed++ < batch) {
    const item = state.queue[0]
    try {
      const url = new URL(item.url)
      if (!['file:', 'https:', 'http:'].includes(url.protocol)) throw Error('bad scheme')
      if (url.protocol !== 'file:' && done()) await sleep(500)
      const html = await readSource(url, guard)
      const { doc, result } = staticPage(html, url.href, schema)
      const links = select(doc, link)
      if (links.length > 512) throw Error('link limit exceeded')
      for (const node of links) {
        const href = node.getAttribute('href')
        if (!href) continue
        let next
        try {
          const base = doc.querySelector('base[href]')?.getAttribute('href') || url
          next = new URL(href, new URL(base, url))
          next.hash = ''
          await guard(next)
        } catch {
          state.skipped.scope++
          continue
        }
        const code = admit(packed, Buffer.from(next.href), item.depth + 1, depth, pages)
        if (code !== 0) {
          state.skipped[['', 'duplicate', 'depth', 'limit'][code] ?? 'scope']++
          continue
        }
        state.queue.push({ url: next.href, depth: item.depth + 1 })
        packed = Buffer.concat([packed, Buffer.from(next.href + '\0')])
      }
      state.records.push(result)
    } catch (e) {
      state.failures.push({ url: item.url, error: e.message.slice(0, 250) })
    }
    state.queue.shift()
    if (checkpoint) await save(checkpoint, state)
  }
  return {
    ...state,
    backend,
    finished: !state.queue.length,
    complete:
      !state.queue.length &&
      !state.failures.length &&
      !state.skipped.limit &&
      state.records.every((r) => r.complete),
  }
}
