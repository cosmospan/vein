import { readdirSync, readFileSync } from 'node:fs'
export const read = (path) => {
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return ''
  }
}
// Some cloud kernels omit task/*/children. Reconstruct from parent PIDs.
export function tree(pid) {
  if (process.platform !== 'linux') return 0
  const links = new Map()
  const sizes = new Map()
  for (const key of readdirSync('/proc')) {
    if (!/^\d+$/.test(key)) continue
    const info = read('/proc/' + key + '/status')
    const parent = Number(info.match(/PPid:\s+(\d+)/)?.[1])
    if (!links.has(parent)) links.set(parent, [])
    links.get(parent).push(+key)
    sizes.set(+key, Number(info.match(/VmRSS:\s+(\d+)/)?.[1] || 0))
  }
  const stack = [pid]
  let rss = 0
  while (stack.length) {
    const id = stack.pop()
    rss += sizes.get(id) || 0
    stack.push(...(links.get(id) || []))
  }
  return rss / 1024
}
