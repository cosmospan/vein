// A responsive package directory with repeated styles and distinct text.
export const viewports = [390, 800, 1280]
export const catalog = `<!doctype html><style>
:root {--gap:12px;--ink:#222}
body { margin:0; font-size:16px; font-family:Arial }
main {display:grid;grid-template-columns:repeat(3,1fr);gap:var(--gap)}
@media(max-width:900px){main{grid-template-columns:repeat(2,1fr)}}
@media(max-width:540px){main{grid-template-columns:1fr}}
article {padding:16px; background:#f4f4f6; color:var(--ink)}
article h2 {margin:0; font-size:20px; line-height:24px}
p {line-height:22px;margin:8px 0}
a {display:block;font-size:14px;line-height:20px;color:#ad2445}
</style><main>${Array.from(
  { length: 120 },
  (_, i) => `<article>
<h2>Module ${i}</h2><p>Read the documentation for package-${i} and check its dependencies before upgrading your project to version ${i}.0.</p>
<a href="/module/${i}">Open module ${i}</a></article>`,
).join('')}</main>`
