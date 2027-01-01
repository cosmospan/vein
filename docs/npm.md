# Vein

Inspect static HTML, extract structured data and verify layout from Node.js, the command line or MCP. Vein uses [Blood](https://blood-lang.org/) for layout, painting and hit testing.

[Developer guide](https://vein.cosmospan.com/docs/) · [Playground](https://vein.cosmospan.com/playground/) · [Source](https://github.com/cosmospan/vein) · [Benchmarks](https://github.com/cosmospan/vein/blob/main/BENCHMARKS.md)

Vein is licensed under Apache 2.0. The package includes `LICENSE`, the Vein attribution in `NOTICE` and separate licenses for bundled components in `THIRD_PARTY_NOTICES.txt`.

## Install the beta

Use Node.js 26 or newer. The package includes the Blood WebAssembly runtime and TypeScript declarations. Keep platform-specific optional dependencies enabled for font measurement and image export.
TypeScript projects should also install Node declarations with `npm install --save-dev @types/node@26`.

~~~sh
npx --yes vein-engine@beta doctor
npm install vein-engine@beta
npx vein --help
~~~

The diagnostic checks layout, resizing, hit testing and PNG capture. A healthy package reports `"ok":true` and `"backend":"wasm"`. Build the [native backend from source](https://github.com/cosmospan/vein/blob/main/docs/guide.md#native-and-webassembly-tests) if you need the shared library.

## Inspect a page

Run these commands inside your project. Use a fresh output path for each capture.

~~~sh
node -e "require('node:fs').writeFileSync('sample.html','<h1>Catalog</h1><a href=/items>Items</a>',{flag:'wx'})"
npx vein observe sample.html
npx vein markdown sample.html
npx vein screenshot sample.html --width 390 --full-page --out sample.png
npx vein pdf sample.html --out sample.pdf
~~~

Vein also accepts HTTP and HTTPS URLs. Page scripts stay inert. External stylesheets, images and dynamic requests are unsupported. Check warnings before relying on layout. PDFs contain one raster image. Full-page height is limited to 4,096 CSS pixels.

## Node.js

Save as `inspect.mjs` and run `node inspect.mjs` after creating the sample above.

~~~js
import { readDocument, openSession } from 'vein-engine'
import { writeFile } from 'node:fs/promises'

const { data } = await readDocument('sample.html', ['markdown', 'links'])
console.log(data.markdown, data.links)

const page = await openSession('sample.html', { width: 390, height: 640 })
console.log(page.observe().controls)
await writeFile('mobile.png', page.capture(), { flag: 'wx' })
~~~

Use `readDocument` for source data. It skips layout and painting. Use `openSession` for control bounds, responsive layouts, popover actions and captures. Treat exported HTML, Markdown and URLs as untrusted input.

## Repeated requests

Start one local service for a set of trusted sources. Each request reads the selected source again. The client can only request IDs from the manifest.

~~~js
import { serveBatch } from 'vein-engine'

const service = await serveBatch({ catalog: 'sample.html' })
try {
  const response = await fetch(service.url + '/v1/markdown', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + service.token, 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'catalog' }),
  })
  if (!response.ok) throw Error('HTTP ' + response.status)
  console.log(await response.text())
} finally {
  await service.close()
}
~~~

For PNG bytes, POST `{"id":"catalog","width":800,"height":600}` to `/v1/screenshot`. Keep the token private. See the [batch limits](https://github.com/cosmospan/vein/blob/main/docs/guide.md#batch-requests).

## MCP

Replace the source with an absolute HTML path or a trusted URL. This configuration gives the client access to one document.

~~~json
{
  "mcpServers": {
    "vein": {
      "command": "npx",
      "args": ["--yes", "vein-engine@beta", "mcp", "/absolute/path/to/sample.html"]
    }
  }
}
~~~

Start with `doctor`, then `observe`. Use the returned references for actions. Resize and successful actions issue new references.
