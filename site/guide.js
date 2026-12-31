import { navigation } from './navigation.js'

const contents = document.querySelector('.contents')
const links = [...contents.querySelectorAll('a')]
const sections = links.map((a) => document.getElementById(a.hash.slice(1)))
const narrow = matchMedia('(max-width: 900px)')

function fitContents() {
  contents.open = !narrow.matches
}
fitContents()
narrow.addEventListener('change', fitContents)
function closeContents() {
  if (narrow.matches) contents.open = false
}
contents.addEventListener('click', (e) => {
  if (e.target.closest('a')) closeContents()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && narrow.matches && contents.open) {
    closeContents()
    contents.querySelector('summary').focus()
  }
})
navigation(
  sections.map((section, i) => [
    links[i].textContent,
    section.id,
    closeContents,
    section.innerText.replace(/\s+/g, ' '),
  ]),
)
const summary = contents.querySelector('summary')
const header = document.querySelector('header')
let active, aligned
let layoutWidth = innerWidth
function trackSection() {
  const offset = header.offsetHeight + (narrow.matches ? summary.offsetHeight : 0) + 56
  if (narrow.matches && contents.open) return
  const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
  const index = atEnd
    ? sections.length - 1
    : Math.max(
        0,
        sections.findLastIndex((section) => section.getBoundingClientRect().top <= offset),
      )
  // Remember an exact anchor landing, but release it as soon as the reader
  // scrolls away. A width change can reflow everything above the heading.
  if (layoutWidth === innerWidth) {
    const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)
    aligned =
      Math.abs(sections[index].getBoundingClientRect().top - padding) <= 1 ? sections[index] : null
  }
  if (active === links[index]) return
  active?.removeAttribute('aria-current')
  active = links[index]
  active.setAttribute('aria-current', 'location')
  summary.textContent = 'Guide  /  ' + active.textContent
  if (!narrow.matches) {
    const top = active.offsetTop - contents.scrollTop
    if (top < 0 || top + active.offsetHeight > contents.clientHeight)
      contents.scrollTop = active.offsetTop - contents.clientHeight / 2
  }
}
contents.addEventListener('toggle', trackSection)
window.addEventListener('scroll', trackSection, { passive: true })
window.addEventListener('resize', () => {
  if (layoutWidth !== innerWidth && aligned && location.hash === '#' + aligned.id)
    aligned.scrollIntoView({ behavior: 'instant' })
  layoutWidth = innerWidth
  trackSection()
})
trackSection()
