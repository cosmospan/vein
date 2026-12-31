// Only named presets cross the URL boundary. Both hosts render the local fixture.
export const playground = 'https://vein.cosmospan.com/playground/'
export function parseLayout(hash) {
  const invalid = () => {
    throw Error('Invalid playground settings')
  }
  if (hash.length > 128 || !hash.startsWith('#')) invalid()
  const params = new URLSearchParams(hash.slice(1))
  const width = params.get('width')
  const menu = params.get('menu') ?? 'closed'
  if (!['390', '900', '1024', '1280'].includes(width) || !['closed', 'open', 'origin'].includes(menu))
    invalid()
  for (const [key, value] of params) {
    if (params.getAll(key).length !== 1) invalid()
    if (key !== 'width' && key !== 'menu' && !(['stack', 'feature'].includes(key) && value === '1'))
      invalid()
  }
  return { width: Number(width), menu, stack: params.has('stack'), feature: params.has('feature') }
}

export function layoutHash({ width, menu, stack, feature }) {
  const params = new URLSearchParams({ width })
  if (stack) params.set('stack', '1')
  if (feature) params.set('feature', '1')
  if (menu !== 'closed') params.set('menu', menu)
  return '#' + params
}

const responsive = `
@media (max-width: 600px) {
  :root { --gutter: 16px }
  main { padding: 18px var(--gutter) }
  .brand { font-size: 18px }
  .label { width: 120px }
  .rule { margin: 8px 0 20px }
  h1 { font-size: 22px; line-height: 28px; width: 170px }
  button { flex: none; width: 140px }
  .grid { grid-template-columns: 1fr; gap: var(--gutter) }
  article { padding: 16px }
}
`
const stacked = `
.bar { flex-direction: column; align-items: flex-end; gap: 12px }
.bar h1 { align-self: flex-start; max-width: 100% }
`
const featured = `
article { grid-column: 1 / -1; background: #fce5eb }
article + article { grid-column: auto; background: white }
@media (min-width: 601px) {
  .grid { grid-template-columns: repeat(3, 1fr); grid-auto-rows: auto }
  article { padding: 18px }
  article p { height: auto }
}
`

export function layoutHTML(fixture, { stack, feature, menu }) {
  const extra = responsive + (stack ? stacked : '') + (feature ? featured : '')
  const html = fixture.replace('</style>', extra + '</style>')
  if (menu !== 'origin') return html
  // Remove the actual anchor for the negative test so the canvas, HTML and
  // verification all describe the same failed placement.
  return html
    .replace('position-anchor:--trigger;', '')
    .replace('</style>', '\n#menu { top: 0; right: auto; left: 0 }\n</style>')
}
