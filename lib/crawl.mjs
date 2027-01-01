import { validateFields } from './fields.mjs'
import { admit, backend } from './core.mjs'
import { digest, asURL, scope, readSource, select, staticPage } from './source.mjs'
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
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const invalid = () => {
  throw Error('invalid checkpoint')
}

function validate(state, config, start, schema, pages, depth) {
  if (!object(state) || typeof state.config !== 'string') invalid()
  if (state.config !== config) throw Error('checkpoint configuration mismatch')
  const { queue, records, failures, skipped } = state
  if (
    ![queue, records, failures].every(Array.isArray) ||
    queue.length + records.length + failures.length > pages ||
    !object(skipped)
  )
    invalid()
  for (const key of ['scope', 'depth', 'duplicate', 'limit'])
    if (!Number.isSafeInteger(skipped[key]) || skipped[key] < 0 || skipped[key] > pages * 512) invalid()

  const seen = new Set()
  function check(href) {
    if (typeof href !== 'string' || href.length > 4096 || seen.has(href) || href.includes('#')) invalid()
    const url = URL.parse(href)
    if (
      !url ||
      url.href !== href ||
      url.origin !== start.origin ||
      url.protocol !== start.protocol ||
      url.username ||
      url.password
    )
      invalid()
    seen.add(href)
  }
  let last = 0
  for (const item of queue) {
    check(item?.url)
    if (
      !Number.isInteger(item.depth) ||
      item.depth < last ||
      item.depth > depth ||
      (item.depth === 0) !== (item.url === start.href)
    )
      invalid()
    last = item.depth
  }
  for (const entry of failures) {
    check(entry?.url)
    if (typeof entry.error !== 'string' || entry.error.length > 250) invalid()
  }
  for (const record of records) {
    check(record?.source)
    const { data, errors, evidence, complete, snapshot } = record
    if (
      record.engine !== 'vein' ||
      record.mode !== 'source-dom' ||
      ![data, errors, evidence].every(object) ||
      typeof snapshot !== 'string' ||
      !snapshot ||
      !/^[a-f0-9]{64}$/.test(record.digest) ||
      complete !== !Object.keys(errors).length ||
      !Array.isArray(record.warnings)
    )
      invalid()
    const fields = Object.keys(schema)
    if (
      Object.keys(data).length !== fields.length ||
      Object.keys(errors).length + Object.keys(evidence).length !== fields.length
    )
      invalid()
    for (const key of fields) {
      if (!Object.hasOwn(data, key)) invalid()
      if (Object.hasOwn(errors, key)) {
        if (
          data[key] !== null ||
          !['missing', 'ambiguous', 'incomplete_list', 'output_limit', 'invalid'].includes(errors[key])
        )
          invalid()
        continue
      }
      const proof = evidence[key],
        spec = schema[key]
      const list = spec.all ? data[key] : [data[key]]
      if (
        !Array.isArray(list) ||
        !list.length ||
        list.length > 4096 ||
        !list.every((value) => typeof value === 'string' && value.length) ||
        !object(proof) ||
        proof.snapshot !== snapshot ||
        proof.selector !== (spec.selector ?? spec) ||
        proof.attr !== (spec.attr ?? null) ||
        !Array.isArray(proof.indices) ||
        proof.indices.length !== list.length ||
        !proof.indices.every((index, i) => index === i)
      )
        invalid()
    }
  }
  if (!seen.has(start.href) || (queue[0]?.url === start.href && seen.size !== 1)) invalid()
  return [...seen]
}

export async function crawl(
  source,
  schema,
  { checkpoint, resume = false, pages = 10, depth = 3, batch = 1000, link = 'a[href]' } = {},
) {
  validateFields(schema)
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
  let seen = [start.href]
  if (checkpoint) {
    if (resume) {
      const saved = await readFile(checkpoint, 'utf8')
      try {
        state = JSON.parse(saved)
      } catch {
        invalid()
      }
      seen = validate(state, config, start, schema, pages, depth)
      // Recheck queued paths now and still enforce scope on every read.
      // A removed file must remain a recoverable per-page failure.
      if (start.protocol === 'file:')
        for (const item of state.queue) {
          try {
            await guard(new URL(item.url))
          } catch (error) {
            if (!error.code) invalid()
          }
        }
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
  let storage = Buffer.from(seen.join('\0') + '\0')
  let packed = storage
  // Append to a growing buffer. Only the initialized prefix crosses the ABI.
  function append(bytes) {
    const end = packed.length + bytes.length + 1
    if (end > storage.length) {
      storage = Buffer.allocUnsafe(Math.min(4097 * pages, Math.max(end, 2 * storage.length)))
      packed.copy(storage)
    }
    bytes.copy(storage, packed.length)
    storage[end - 1] = 0
    packed = storage.subarray(0, end)
  }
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
      const base = links.length && doc.querySelector('base[href]')?.getAttribute('href')
      const resolved = base ? URL.parse(base, url) : url
      for (const node of links) {
        const href = node.getAttribute('href')
        if (!href) continue
        let next
        try {
          if (!resolved) throw Error('invalid base URL')
          next = new URL(href, resolved)
          next.hash = ''
          await guard(next)
        } catch {
          state.skipped.scope++
          continue
        }
        const bytes = Buffer.from(next.href)
        const code = admit(packed, bytes, item.depth + 1, depth, pages)
        if (code !== 0) {
          state.skipped[['', 'duplicate', 'depth', 'limit'][code] ?? 'scope']++
          continue
        }
        state.queue.push({ url: next.href, depth: item.depth + 1 })
        append(bytes)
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
