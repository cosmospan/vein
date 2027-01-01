# Vein developer guide

[Quickstart](../README.md#verify-your-first-click) · [Playground](#playground-replay) · [CLI](#cli) · [Node API](#node-api) · [MCP](#mcp) · [Crawling](#crawl-and-resume) · [CSS](#css-coverage) · [Build](#build-and-test) · [Diagnostics](#backends-and-troubleshooting)

The examples use Node.js 26 and the **0.2 beta checkout**. Run the source examples from the repository root. For a different version, follow the documentation at its [release tag](https://github.com/cosmospan/vein/releases).

## Install the npm beta

The `vein-engine` beta is in release testing. Use Node.js 26 and the local archive until the npm listing is available. These commands build the package from the checkout and install it into a separate project. No Blood compiler or browser download is needed.

~~~sh
npm ci --ignore-scripts
npm run pack:beta
mkdir ../vein-client
cd ../vein-client
npm init -y
npm install ../vein/build/npm/vein-engine-0.2.0-beta.1.tgz
npx vein doctor
~~~

After the registry release, use `npm install vein-engine@beta` in your project or `npx --yes vein-engine@beta doctor` for a one-off check. The npm package bundles the [Blood](https://blood-lang.org/) WASM runtime, the `vein` executable and TypeScript declarations.

~~~sh
node --input-type=module <<'JS'
import { Session } from 'vein-engine'
const page = new Session('<h1>Catalog</h1><a href="/items">Items</a>')
console.log(page.read(['markdown', 'links']).data)
JS
~~~

Use `npx vein` in place of `node cli.mjs` for installed commands. The remaining examples use the source checkout and its `examples/` fixtures.

## Playground replay

[Open the mobile example](https://vein.cosmospan.com/playground/#width=390&stack=1&feature=1&menu=open) to inspect a 390 px layout with a stacked toolbar. The Categories menu sits 8 px below the button. Select **Test menu at (0, 0)** to move the menu to the top left. The preview, HTML and placement check update together. **Restore anchor** returns the menu to the button.

**Copy link** saves the viewport, toolbar, first card and menu settings in the URL. **Copy command** gives you a local replay for that layout. From the checkout, run the example with a fresh output filename.

~~~sh
node examples/replay.mjs "#width=390&stack=1&feature=1&menu=open" --out mobile.png
~~~

The [replay script](../examples/replay.mjs) accepts the quoted fragment or the complete public playground link. It reads the fixture in your checkout and makes no network request. The JSON includes the backend, button bounds, action result and extracted fields. Browser and system fonts can differ, so compare the reported geometry before comparing pixels.

| Menu setting | Action result | Exit on successful extraction |
| --- | --- | --- |
| Closed (default) | `null` | 0 |
| `menu=open` | `verified` for the anchored menu | 0 |
| [`menu=origin`](https://vein.cosmospan.com/playground/#width=390&stack=1&feature=1&menu=origin) | `placement_mismatch` at the page origin | 2 |

## CLI

A clean production install uses the bundled [Blood](https://blood-lang.org/) WebAssembly module. Leave optional npm packages enabled so Canvas can load the bindings for your platform.

~~~sh
npm ci --omit=dev --ignore-scripts
node cli.mjs doctor
node cli.mjs --help
~~~

| Command | Result |
| --- | --- |
| `viewports` | One source read and an ordered `views` array of observations at each requested width |
| `observe` | Laid-out controls, bounding boxes, references, warnings and snapshot ID |
| `extract` | Selected fields, per-field errors and evidence |
| `text`, `markdown`, `html`, `links`, `metadata`, `tables` | [Document exports](#document-exports) with optional file output |
| `render` | PNG capture at the requested viewport |
| `screenshot`, `pdf` | PNG or raster PDF with optional `--full-page` |
| `batch` | [Fresh screenshots and Markdown by source ID](#batch-requests) |
| `serve` | [Authenticated local HTTP session](#local-http-session) |
| `run` | A job with optional action, expectation, extraction and capture |
| `crawl` | Page records, failures, skipped links and the remaining queue |
| `mcp` | A stdio session bound to the selected page |

~~~sh
node cli.mjs observe examples/directory.html --width 900 --height 800
node cli.mjs extract examples/directory.html --job examples/fields.json
node cli.mjs render examples/overlay.html --out anchor.png
node cli.mjs run examples/directory.html --job examples/job.json --out frame.png
~~~

The CLI writes JSON to stdout and errors to stderr. Existing files are protected. Use a fresh output path when repeating a capture. If a job requests `capture: true`, pass `--out` to specify the PNG path. Crawl options such as `--resume` apply only to `crawl`. The `mcp` command accepts a source and optional viewport dimensions.

| Exit | Meaning |
| --- | --- |
| `0` | Command succeeded. A deliberately paused crawl also returns 0 with `finished: false`. |
| `1` | The command failed. Check stderr for the cause. |
| `2` | Extraction was incomplete or the action failed verification. Check `errors`, `warnings` and `action.status`. |

## Document exports

Use one source read for any combination of six formats. The CLI prints JSON. Add `--out` to save plain text, Markdown or HTML directly, or the selected structured value as JSON.

~~~sh
node cli.mjs markdown examples/directory.html --out directory.md
node cli.mjs links examples/directory.html
node cli.mjs metadata examples/directory.html
node cli.mjs screenshot examples/directory.html --width 390 --full-page --out directory.png
node cli.mjs pdf examples/directory.html --width 390 --full-page --out directory.pdf
~~~

~~~sh
node --input-type=module <<'JS'
import { readDocument, openSession } from './index.mjs'

const file = 'examples/directory.html'
const { data, digest } = await readDocument(file, ['text', 'markdown', 'links', 'metadata', 'tables'])
console.log(digest, data.links[0], data.markdown)

const session = await openSession(file, { width: 390, height: 640 })
console.log(session.read(['text']).snapshot)
const pdf = session.capture({ format: 'pdf', fullPage: true })
console.log(pdf.length)
JS
~~~

`readDocument` parses once and returns a SHA-256 digest of the input string. It skips CSS, fonts and painting. `session.read` uses the current DOM and open popovers and returns the session snapshot ID. Both default to `['text']`. Text follows document order and omits scripts, templates, hidden attributes and closed popovers. CSS-hidden content can still appear.

| Format | Output |
| --- | --- |
| `text` | Normalized lines with image alt text |
| `markdown` | Headings, emphasis, lists, code, links and simple pipe-separated rows |
| `links` | Label, raw `href` and resolved HTTP(S) `url` when available. No links are followed. |
| `metadata` | Title, language, description, author and resolved HTTP(S) canonical URL |
| `tables` | Captions and arrays of physical rows and cells. Spans remain unexpanded. |
| `html` | Serialized document element, including scripts and hidden content |

Treat all exported content as untrusted. Sanitize HTML and rendered Markdown before inserting them into another page. The source and export budgets are each 4 MiB. Requests for links accept up to 4,096 anchors.

`session.capture()` returns PNG bytes. PDF embeds one raster image at 96 CSS pixels per inch. Text in the PDF is part of the image. With `fullPage: true`, Vein extends the output vertically to include laid-out content at the original viewport width. Height media queries, viewport units and control references retain their original values. Fixed overlays appear once. Pages taller than 4,096 px return an error. Use viewport capture for longer documents.

### Text rendering

The CLI uses the system text renderer and looks up fonts on demand. Set `VEIN_TEXT_RENDERER=portable` for the canvas library's portable renderer. Font availability and fallback still affect line breaks and pixels. The Node API respects the host application's canvas settings. For consistent results, pin the OS, font files and renderer. Vein estimates the normal line gap for Times New Roman, Arial and their Liberation equivalents. Use explicit line heights for precise spacing.

## Local HTTP session

Run `node cli.mjs serve examples/directory.html`. The first line contains a loopback URL and a fresh bearer token. Keep that line private. Pass the two values as `VEIN_URL` and `VEIN_TOKEN` in a second terminal.

~~~sh
curl -fsS "$VEIN_URL/read" -H "Authorization: Bearer $VEIN_TOKEN" \
  -H 'Content-Type: application/json' -d '{"formats":["text","links"]}'
~~~

Each POST uses the same page. The routes `/observe`, `/resize`, `/act`, `/extract`, `/read` and `/capture` take the JSON arguments in the [MCP table](#mcp). Send `{}` to observe. Capture returns raw PNG or PDF bytes. Check `X-Vein-Snapshot` to correlate responses with the current session.

The server binds only to 127.0.0.1 on an OS-assigned port. Requests with an Origin header, an invalid token or a body over 64 KiB are refused. The launching command chooses the document. Clients cannot navigate, evaluate scripts or write server files. The API uses Vein's own routes. CDP and WebDriver are unsupported. Stop the process with Ctrl+C to invalidate the token.

## Batch requests

Use `batch` to capture independent pages without starting a process per page. The launcher supplies a trusted JSON object mapping IDs to HTML paths or HTTP(S) URLs. Local paths resolve from the launch directory. Each request opens the source again. DOMs, popovers and action references stay local to one request.

~~~sh
node cli.mjs batch examples/sources.json
~~~

Keep the printed URL and token private. Set `VEIN_URL` and `VEIN_TOKEN` in another terminal as for the local session.

~~~sh
curl -fsS "$VEIN_URL/v1/markdown" -H "Authorization: Bearer $VEIN_TOKEN" \
  -H 'Content-Type: application/json' -d '{"id":"directory"}'
curl -fsS "$VEIN_URL/v1/screenshot" -H "Authorization: Bearer $VEIN_TOKEN" \
  -H 'Content-Type: application/json' -d '{"id":"overlay","width":800,"height":600}' -o overlay.png
~~~

The endpoints return Markdown or PNG bytes and an `X-Vein-Backend` header. Markdown reads the source DOM. PNG uses the full static renderer. Scripts remain inert. Use `observe` separately to inspect layout warnings. Requests cannot supply URLs, paths or code. Only register sources you trust the client to read repeatedly, including any private network destinations.

- Up to 1,024 IDs of 1–64 ASCII letters, digits, hyphens or underscores.
- Both screenshot dimensions are required. Each must be 1–4,096 and their product at most 2,097,152.
- The service accepts up to 16 outstanding requests and runs four jobs at once. Retry HTTP 503 with backoff. HTTP 400 indicates invalid arguments, a failed source read or an unsupported operation.
- The loopback, token, Origin and body limits match the local session. Source reads retain the HTML content type, redirect refusal, timeout and size checks. The service does not crawl links.

In Node, `const service = await serveBatch({ directory: 'examples/directory.html' })` returns `url`, `token` and `close()`. Import `serveBatch` from `./index.mjs` in the checkout. Call `await service.close()` in a `finally` block.

## Compare viewports

Run a responsive check with one file read or HTTP request. Supply 1 to 16 comma-separated widths. Width and height must be integers from 1 to 4096 CSS pixels. The default height is 800 px.

~~~sh
node cli.mjs viewports examples/directory.html --width 900,1280
~~~

In `views[0].controls[0].box`, the Categories button starts at x = 744. In the second view it starts at x = 1004. Each view has its own viewport, snapshot, controls and warnings. This command only observes the page. Use a session to keep a menu open across widths.

## Node API

Use [`openSession`](../lib/run.mjs) when a workflow needs to inspect the same page before and after an action. A control reference belongs to one snapshot.

~~~sh
node --input-type=module <<'JS'
import { backend, openSession } from './index.mjs'

const page = await openSession('examples/directory.html', { width: 900, height: 800 })
const button = page.observe().controls.find(c => c.name === 'Categories' && c.actionable)
if (!button) throw Error('Categories is unavailable')

const before = page.frame
const action = page.act(button.ref, {
  selector: '#menu', below: true, gap: 8, edge: 'right'
})
if (action.status !== 'verified') throw Error(JSON.stringify(action))
const result = page.extract({ title: 'h1' })
console.log(backend, action.observed, result.data.title)
console.log(result.snapshot === action.snapshot, before.png().length, page.frame.png().length)
JS
~~~

At 900 px the menu starts at `[636, 224]`. Coordinates are integer CSS pixels in `[x, y, width, height]` order. Reading `frame.png()` paints that frame on demand, even if a later action has already refreshed the session.

To check an open popover at another width, call `const view = page.resize(1280, 800)` after the action. Use the new references from `view.controls`. If layout or observation fails during a resize, the previous viewport, frame, snapshot and references remain valid. Saved frames remain available for capture. Resize reuses text measurements within this session. If you change installed fonts, start a new process.

| [Node API](../index.mjs) | Use |
| --- | --- |
| `doctor()` | Verify the selected backend on an isolated in-memory fixture. Returns the Node and Vein versions, platform, architecture and check results. |
| `session.resize(width, height)` | Recompute the current page and return a new observation. Call on a Session instance. |
| `new Session(html, source, width, height)` | Supply an HTML string directly. |
| `openSession(source, viewport)` | Open a path or URL. Call `observe()` again after an action refreshes the scene. |
| `run(source, job)` | Run one job. Set `capture: true` for a PNG buffer in `png`. See [job.json](../examples/job.json). |
| `scrape(source, fields)` | Extract from the source DOM without layout. |
| `crawl(source, fields, options)` | Follow scoped links and collect page records. |
| `backend` | Read the selected engine backend. |

The viewport defaults to 1280 × 800. Both dimensions must be integers from 1 through 4096. An observation lists at most 256 controls. `limitReached` is true only if more controls were omitted. You can annotate or change returned rectangles and warning lists without changing the session.

Offscreen controls can have geometry without being actionable. Vein tests the center of the control, honors inherited `pointer-events` and checks whether a disabled fieldset applies. An empty box cannot receive a click.

## Placement checks

A selector alone checks that the popover is visible and is the button’s actual target. To check its position, set `below` to `true`. The CLI, Node API and MCP reject `gap`, `edge` or `tolerance` without `below: true` before dispatching the click.

Use this job with `examples/directory.html` for an exact check.

~~~json
{
  "click": "button",
  "expect": {
    "selector": "#menu",
    "below": true,
    "gap": 8,
    "edge": "right",
    "tolerance": 0
  }
}
~~~

| Option | Default | Meaning |
| --- | --- | --- |
| `gap` | 4 | CSS pixels from the button’s bottom to the menu’s top. Integers from −16384 to 16384. |
| `edge` | `right` | Align both right edges or both left edges (`left`). |
| `tolerance` | 1 | Maximum absolute error on each axis, in CSS pixels. Integers from 0 to 1024. Use 0 for an exact match. |

When Vein can measure the intended panel, `action.placement` reports the expected origin, requested and measured gaps, edge, tolerance and signed offset. MCP returns `placement` directly on the `act` result. The offset `delta` is the observed origin minus the expected origin in `[x, y]` order. Positive values point right and down.

In the [misplaced mobile example](https://vein.cosmospan.com/playground/#width=390&stack=1&feature=1&menu=origin), the menu opens at `[0, 0]` instead of `[110, 187]`. A delta of `[-110, -187]` means the menu is 110 px too far left and 187 px too high. **Show expected position** outlines the target on the preview. Saved PNGs contain only the rendered page.

Check `status` first. A hidden, ambiguous or unexpected target has no placement measurement. A nonzero delta within tolerance can still be `verified`.

## Field extraction

[fields.json](../examples/fields.json) and [job.json](../examples/job.json) show how to request fields. The same schema works with `scrape`, session extraction, CLI jobs and MCP.

| Field definition | Meaning |
| --- | --- |
| `"h1"` | Text from exactly one matching element |
| `{ "selector": "article h2", "all": true }` | Text from every match in document order |
| `{ "selector": "a", "attr": "href" }` | A single link's source attribute |

Allowed attributes are `href`, `title`, `datetime`, `alt`, `src` and lowercase `data-*` names containing letters, digits or hyphens. Selectors may contain up to 256 characters. Each query can match up to 4,096 nodes. Request 1–64 fields per extraction.

Failed fields return `null` and an error such as `missing`, `ambiguous`, `incomplete_list` or `output_limit`. Successful fields include their snapshot ID, selector, requested attribute and zero-based match indices. The source and timestamp apply to the entire result. Archive the original input separately if you need to reproduce a digest.

Plain CLI `extract` without a viewport, output file or `waitFor`, and all `crawl` jobs, skip loading Canvas and the CSS parser. DOM text can include hidden content. Page scripts remain inactive.

For rendered sessions, Vein measures text during layout when it affects box size or placement. Short labels in fixed-size boxes can wait until capture. Use `frame.png()` to get an independent PNG buffer. Editing it leaves the frame and later exports intact.

For exports up to 2,097,152 pixels, the Node renderer can reuse one private canvas per worker and cache its last PNG up to 1 MiB. Larger frames release their private canvas after export. Each can keep up to 256 KiB of compressed PNG data. Larger files require a redraw on the next request. Reading `frame.canvas` gives the caller a dedicated, mutable canvas and disables PNG reuse for that frame. Any subsequent export includes your edits.

| Input | Limit |
| --- | --- |
| UTF-8 document | 4 MiB |
| Text node | 2 MiB |
| Parsed tree | 100,000 nodes, depth 80 |
| Combined extracted values | 256 KiB |

Try the [live selector example](https://vein.cosmospan.com/#engine) with `.version`. The web example uses the browser's selectors. Node uses LinkeDOM, so advanced selector support may differ. Both share [field validation](../lib/fields.mjs).

## MCP

~~~sh
node cli.mjs mcp examples/directory.html
~~~

The server waits for an MCP client on stdio. It opens one page selected by the operator. Tools cannot select arbitrary files, navigate to other pages or evaluate scripts. For a client configuration, replace both occurrences of `/path/to/vein` with the absolute checkout path.

~~~json
{
  "mcpServers": {
    "vein": {
      "command": "node",
      "args": ["/path/to/vein/cli.mjs", "mcp", "/path/to/vein/examples/directory.html"]
    }
  }
}
~~~

| Tool | Arguments | What to check |
| --- | --- | --- |
| `doctor` | `{}` | Check layout, hit testing, resizing and PNG export. The active document and its references stay intact. |
| `observe` | `{}` | Find the actionable Categories button and copy its `ref`. |
| `resize` | `{"width":900,"height":600}` | The returned observation replaces earlier references. Capture uses the new dimensions. |
| `act` | `ref` and the `expect` object from [job.json](../examples/job.json) | Look for `status: "verified"` and a new snapshot ID. |
| `extract` | `fields` from the same job | Match the snapshot ID against the action result and check `complete`. |
| `read` | `{"formats":["markdown","links"]}` | Read document content and check the current snapshot. |
| `capture` | `{}` or `{"format":"pdf","fullPage":true}` | Receive a PNG image or an embedded PDF resource. |

Only declarative button popovers are actionable. Center-point hit testing rejects covered and offscreen targets. For a geometry check, pass `expect` as described in [Placement checks](#placement-checks). Omitting the expectation leaves the action unverified. A successful geometry check cannot confirm a transaction outside the page.

## Crawl and resume

~~~sh
node cli.mjs crawl examples/directory.html --job examples/fields.json --checkpoint demo.checkpoint.json --batch 1
node cli.mjs crawl examples/directory.html --job examples/fields.json --checkpoint demo.checkpoint.json --resume
~~~

The first command saves one record and leaves one page in `queue`. The second reads the archive, skips its duplicate link back to the index and finishes with two `records` containing five packages.

- **Limits** default to ten pages, depth three and links matching `a[href]`. Set `--pages`, `--depth`, `--link` and `--batch` as needed. The maximum is 1,000 URLs.
- **Files** stay inside the starting directory and its subdirectories after symlink resolution. The crawler follows HTML files only.
- **HTTP and HTTPS** stay on the initial origin. Vein refuses redirects and spaces subsequent requests by at least 500 ms. The media type must be `text/html`. Parameters such as `charset=utf-8` are allowed. Protocol upgrades are rejected. The 12-second deadline covers the request and body. The 4 MiB limit applies after gzip, deflate or Brotli decoding.
- **Links** resolve against the supplied URL and first base tag. Deduplication drops fragments, preserves query strings and compares exact URL bytes. The resolved URL must fit within 4,096 bytes. Check `skipped` for scope, depth and page limits. Page-budget truncation and failed fields make a result incomplete.
- **Checkpoints** contain the queue, completed pages and failures. Use one writer. Keep the entry point, schema, link selector and limits unchanged when resuming. Vein records failures without automatically retrying them. It rewrites the checkpoint after every page, so use small workloads and protect the file as potentially sensitive.

Crawl only authorized sources and respect site limits. Vein 0.2 has no robots.txt policy engine, hosted workers, anti-abuse service or secret store. Keep credentials out of sources and jobs.

## Backends and troubleshooting

The default `VEIN_BACKEND=auto` selects the local shared library when present. A missing library selects `runtime/vein.wasm`. Vein reports an error if an existing native build is broken or out of date.

| Symptom | Next step |
| --- | --- |
| Native library fails to load | Isolate the issue with `VEIN_BACKEND=wasm node cli.mjs doctor`. Rebuild and check with `VEIN_BACKEND=native node cli.mjs doctor`. |
| Canvas bindings are missing | Reinstall on the target machine with `npm ci --include=optional --ignore-scripts`. |
| `invalid checkpoint` | Vein rejected the saved queue, counters or results before rewriting the file. Restore a trusted copy or start a crawl with a new checkpoint path. |
| `checkpoint configuration mismatch` | Resume with the original source, field schema, link selector, page budget and depth. You can change `--batch`. |
| `EEXIST` | Choose a new capture path or resume the existing checkpoint with matching settings. |
| `stale_ref` | Call `observe` again and use the new reference. |
| Missing field | Inspect the source HTML and warnings. The field may depend on JavaScript. |
| MCP appears idle | Connect a client over stdio. For a one-shot check, use `node cli.mjs doctor`. |

## Engine boundary

| Layer | Responsibilities |
| --- | --- |
| [Blood core](../src) | Layout, text wrapping, CPU box painting, tile damage, anchors, hit testing, geometry checks, whitespace normalization, field validation and URL admission |
| [Node host](../lib) | CLI, MCP, I/O, HTML parsing with parse5 and LinkeDOM, CSS parsing with css-tree, cascade, text measurement and glyphs through Canvas, evidence and checkpoints |
| [Web demo](../demo) | The same Blood exports compiled to WASM. The browser supplies the DOM, parsing and canvas APIs. |

Vein always uses its own renderer. Only the comparison suite opens fixtures in Chromium and Firefox.

## CSS coverage

- Inline styles and style blocks support a subset of selectors, specificity, `!important`, `:root`, inherited case-sensitive custom properties and nested `var()` fallbacks. Media conditions cover screen/all, min/max/exact width or height (px, em, rem), orientation, conjunctions and comma lists.
- Block flow uses integer CSS pixels, positive sibling margin collapse, padding, horizontal auto margins, content/border boxes and min/max constraints. Lengths include px, em, rem, viewport units, horizontal percentages through 100% and simple `calc(50% - 1rem)` widths. Rectangular `overflow:hidden` and `clip` apply to painting and hit tests.
- `width` and horizontal `flex-basis` accept `min-content`, `max-content` and `fit-content`. For text, these use the longest word, the full unwrapped line, or the available space bounded by those two widths. Compound elements use their children's contributions. Intrinsic grid widths are estimates and emit a warning.
- Flex supports rows and single-line columns, including reversed directions. Use `flex`, `flex-flow`, grow, scaled shrink, gaps, auto margins and alignment. Rows support `wrap` and `wrap-reverse`. Single-line rows align children after the parent resolves the final height. Column wrapping and nonzero percentage column bases produce warnings.
- Grid places items in row-major order without filling earlier holes. Use `grid-column: span 2`, `grid-column: 1 / -1` or the start and end longhands within the explicit columns. An item that cannot fit the remaining columns moves to the next row. Unsupported column placements warn and fall back to a single automatic cell.
- Each grid axis accepts up to 128 explicit tracks with fixed lengths, percentages through 100%, fractions, mixed numeric `repeat()` lists and `minmax(0,1fr)`. Rows also accept `auto`. Fractional and percentage rows require a definite grid height. Extra rows size to content by default. To cycle their sizes, set a list such as `grid-auto-rows: 2rem 48px`. Common alignment keywords, `place-items` and `place-self` are supported.
- Complex intrinsic sizes, nested multi-line alignment after stretching, inline flow, typography, stacking and rounded clipping are approximate. Grid row placement and row spans, named lines, implicit columns, percentage element heights, scrolling, external styles, image rendering, page scripting and an event loop remain unsupported. Warnings flag many unsupported features but cannot establish conformance.

Rendering caps scenes at 4,096 visited nodes and 65,536 words. The Blood ABI validates nesting, word ranges and track offsets, limits flex redistribution to 64 passes and rejects excessive paint work. Layout uses integer boxes and 1/64 px text advances. See [the layout implementation](../src/layout.blood) and [record encoder](../lib/geometry.mjs).

## Build and test

For the native library use [Blood 0.0.27](https://github.com/anomalyco/blood/releases/tag/v0.0.27), Clang 16+ and wasm-ld. The [Linux workflow](../.github/workflows/development.yml) pins the archive checksum and sets `BLOOD_CPU=generic`. With a production install, `npm run build:core` builds both Blood targets.

### Offline playground

Run `npm ci --ignore-scripts` and `npm run playground`, then open `build/demo.html` locally.

1. Choose 900 px and check **Feature first card**. The grid changes from two columns to three. The first card expands from 441 px to 900 px.
2. Choose 390 px. The page switches to one 358 px column.
3. Open Categories and check **Stack toolbar**. The button moves and the menu keeps its 8 px gap.
4. Expand **View HTML and CSS**. **Copy HTML** includes the active styles.
5. Expand **Inspect layout geometry** and choose **Copy JSON**. The report records button, menu and card rectangles in CSS pixels alongside the viewport, replay settings and placement result. A closed menu has a null rectangle and verdict.

### Native and WebAssembly tests

~~~sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
npm run test:wasm
npm run test:production
~~~

Use `npm run test:stress` to exercise 3,000 sessions with resizes, stale references and delayed captures. It samples heap, array buffers and RSS after explicit garbage collection. Repeat with `VEIN_BACKEND=wasm` to select the bundled module. On Linux, `npm run test:repro` builds twice and compares six artifact hashes and the bundled WASM. This checks repeatability in the same checkout and toolchain.

The core build produces a native static archive, shared library, C header and WebAssembly module. The full build adds the offline demo. The default tests skip browser comparisons. After a Blood change, inspect the WASM imports, exports and parity results, then copy the reviewed build to `runtime/vein.wasm`. The full gate compares these files byte for byte and uses Playwright for comparisons and website checks. Set `PLAYWRIGHT_BROWSERS_PATH` if using a custom browser cache.

~~~sh
./node_modules/.bin/playwright install chromium --only-shell
./node_modules/.bin/playwright install firefox
npm run gate
~~~

Use trusted fixtures for browser comparisons. Run `npm run gate` before an engine prerelease. The [release workflow](../.github/workflows/release.yml) assembles the static site from the committed WASM module, tests it with Chromium and publishes the static assets. The [npm release procedure](npm-release.md) uses a separate workflow and the beta distribution tag.

### Linux reading view

For unstyled text documents, the optional `vein-reader` executable calls Blood directly. On Debian or Ubuntu install a C++20 compiler, pkg-config, libcurl4-openssl-dev, libxml2-dev, libfreetype-dev, libdeflate-dev and fonts-liberation alongside the [native toolchain](#build-and-test).

~~~sh
npm run build:reader
npm run test:reader
build/vein-reader text examples/directory.html
build/vein-reader screenshot examples/directory.html --width 800 --height 600 --out reading.png
~~~

This Linux host uses libxml2 to read static UTF-8, FreeType with Liberation Serif to draw text and libdeflate to encode grayscale PNG. It flattens content into headings and paragraphs, omits page CSS and media, and simplifies controls. Font coverage and malformed HTML handling differ from the Node renderer. Use `node cli.mjs screenshot` for styled layout. The reader is opt-in and never replaces the crawler, CLI or MCP renderer. See the [startup measurements](../BENCHMARKS.md#cold-reader-screenshots).

### Measure navigation and memory

Run `npm run bench` for three fresh processes and a JSON report in `build/bench.json`. The fixed-height fixture checks link text, destination and geometry over 997 sequential loopback requests. Use `BENCH_FIXTURE=flow BENCH_OUT=build/flow.json npm run bench` to measure text-dependent height separately. Both commands exercise rendered sessions. The CLI crawl command uses source extraction and retains its normal pacing.

Set `BENCH_RETAIN=1` to keep 24 long pages open and measure the change in heap, array buffers and RSS after garbage collection. The worker checks every PNG after the memory sample. Use `BENCH_CORE=0` with this option to omit the other core operations while keeping the checked crawl.

Run `BENCH_VIEWPORTS=1 npm run bench` to time a separate CLI process opening the local directory example at 390, 900 and 1280 px. The `viewportsMs` column includes startup, file access, layout, observation, JSON output and process exit. The harness checks each width, the button and archive geometry, and the three snapshot IDs. On Linux, `viewportsPeakMiB` reports sampled process-tree RSS.

Run `BENCH_PNG=1 npm run bench` to measure first exports, repeat reads and revisits across 12 different 2560 × 1440 pages. The worker checks image dimensions and hashes and reports the change in RSS while all pages are still open. The default core tests also time repeated PNG reads and direct canvas encoding separately.

The `firstResize` row times the first viewport change on a 120-card catalog. The `reflow` row measures 24 further changes after one pass through all three widths. Each change checks every link box against a fresh session. The summary lists the median warm p50 as `reflowMs`. The `freshResize` row measures the first resize from 1280 to 390 px for each of 16 new sessions in a warm worker. Setup is excluded from those samples. `freshResizeMs` reports the median of the worker p50s. The `threeWidths` row times a fresh session at 390 px and changes to 800 and 1280 px, with full observation and rectangle checks at every size.

Compare `crawlPeakMiB` for navigation and `peakTreeMiB` for the full worker, including PNG capture. Process-tree memory sampling requires Linux. The [benchmark report](../BENCHMARKS.md) covers cold starts, operation timings and optional headless comparisons.

## Website and README

The public [developer guide](https://vein.cosmospan.com/docs/) combines the first example in the README with the sections in this file. Edit the Markdown sources to update the site. Keep section headings stable to preserve existing links.

Run `npm run playground` followed by `node tools/site.mjs` to assemble the public site in `edge/build`. Run `node tools/site-test.mjs` to exercise the examples, charts, motion controls and playground in Chromium and Firefox.

With the development dependencies and Playwright Chromium installed, `VEIN_BACKEND=wasm node tools/readme.mjs` regenerates both README images using the website's dot matrix and the sample job. See the [verification report](../TESTS.md) and [benchmark methodology](../BENCHMARKS.md) for test scope and measurements.
