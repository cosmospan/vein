import generate from 'css-tree/generator'
import walk from 'css-tree/walker'

const isVar = (node) => node.type === 'Function' && node.name.toLowerCase() === 'var'

// Keep the parsed tokens only for values that require substitution. Quoted
// strings and URLs containing "var(" are not variable references.
export function specifiedValue(ast) {
  const refs = walk.findAll(ast, isVar)
  return refs.length ? { ast, refs: refs.map((node) => node.children.first?.name) } : generate(ast)
}

export function substitute(value, scope, budget) {
  let invalid = false
  const result = generate(value.ast, {
    decorator: (generator) => ({
      ...generator,
      node(node) {
        if (!isVar(node)) return generator.node(node)
        const name = node.children.first?.name
        if (!name?.startsWith('--')) invalid = true
        else if (scope[name] !== undefined) generator.node({ type: 'Raw', value: scope[name] })
        else if (node.children.size === 3) generator.node(node.children.last)
        else invalid = true
      },
      emit(text) {
        // Bound repeated expansion across the scene, including doubling chains.
        if ((budget.remaining -= text.length) < 0) throw Error('CSS variable budget exceeded')
        generator.emit(text)
      },
    }),
  })
  return invalid ? undefined : result
}

// Compute each local definition once, before inheritance. A descendant's
// overrides must not rebind references in its parent's computed values.
export function computeVariables(local, inherited, budget) {
  const scope = Object.create(inherited)
  const active = []
  function resolve(name) {
    if (!local.has(name) || Object.hasOwn(scope, name)) return Infinity
    const seen = active.indexOf(name)
    if (seen !== -1) return seen
    const value = local.get(name)
    if (typeof value === 'string') {
      const keyword = value.toLowerCase()
      if (keyword === 'inherit' || keyword === 'unset') scope[name] = inherited[name]
      else scope[name] = keyword === 'initial' ? undefined : value
      return Infinity
    }

    // Keep a cycle's members active until its earliest definition finishes.
    // Overlapping cycles and references inside unused fallbacks count too.
    const index = active.length
    if (index >= 128) throw Error('CSS variable depth exceeded')
    active.push(name)
    let earliest = Infinity
    for (const ref of value.refs) earliest = Math.min(earliest, resolve(ref))
    if (earliest < index) return earliest
    if (earliest === index) {
      for (let i = index; i < active.length; i++) scope[active[i]] = undefined
    } else scope[name] = substitute(value, scope, budget)
    active.length = index
    return Infinity
  }
  for (const name of local.keys()) resolve(name)
  return scope
}
