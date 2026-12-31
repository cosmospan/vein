[![Vein — A headless browser engine built with Blood](site/cover.png)](https://vein.cosmospan.com/)

# Vein 0.2 · development

[Current test report](TESTS.md) · [Benchmark method and data](BENCHMARKS.md) · [Published alpha v0.1.0-alpha.2](https://github.com/cosmospan/vein/releases/tag/v0.1.0-alpha.2)

Vein reads static HTML, computes boxes, verifies declarative popovers and returns structured data with evidence. The engine core is written in [Blood](https://blood-lang.org/). It handles [layout](src/layout.blood), [box painting](src/paint.blood), [hit testing and verification](src/agent.blood). Node supplies parsing, text measurement, glyphs and networking. Page JavaScript stays inert.

These instructions target **this unreleased checkout**. The published alpha and [public site](https://vein.cosmospan.com/) have their own instructions. The npm package is private.

## Try it in your browser

Choose **Run example** on the [homepage](https://vein.cosmospan.com/). Run `.version` to get all four package versions. Compare the **HTML** and **JSON output** tabs, then copy the **Shell** command to run from an installed checkout. The example uses the browser’s CSS selectors. The Node API uses LinkeDOM, so advanced selector support can differ. Both paths share [field validation](lib/fields.mjs) and Blood’s text and field checks.

Open search with **Ctrl K** or **⌘ K** to jump to an installation guide or workflow. In the [playground](https://vein.cosmospan.com/playground/), change the viewport and save a PNG without installing anything.

## Start here

Use Node 26 and npm in the repository root. A clean install uses the bundled Blood WebAssembly module. No compiler, browser download or system-wide install is required. Keep platform-specific optional npm dependencies enabled for Canvas.

~~~sh
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
node cli.mjs doctor
node cli.mjs run examples/directory.html --job examples/job.json --out frame.png
~~~

Expect `"ok":true` and `"backend":"wasm"` from doctor in a clean checkout. The job opens Categories, verifies its right edge and 8 px gap, extracts four packages and saves a PNG. Look for `action.status` equal to `verified` and `complete` equal to `true`. Pick a fresh filename each time.

~~~sh
node cli.mjs --help
node cli.mjs observe examples/directory.html --width 900 --height 800
node cli.mjs extract examples/directory.html --job examples/fields.json
node cli.mjs render examples/overlay.html --out anchor.png
npm run bench
~~~

The CLI writes JSON to stdout and errors to stderr. Exit 1 indicates an error. Exit 2 indicates incomplete extraction or an unsuccessful or unverified action. A deliberately paused crawl returns 0 with `finished=false`. Always inspect action status separately from extraction completeness.

### Node API

~~~sh
node --input-type=module <<'JS'
import { backend, openSession, run } from './index.mjs'

const page = await openSession('examples/directory.html', { width: 900, height: 800 })
const button = page.observe().controls.find(c => c.actionable)
const action = page.act(button.ref, { selector: '#menu', below: true, gap: 8 })
console.log(backend, action.status, action.observed)
const { data } = await run('examples/directory.html', { fields: { title: 'h1' } })
console.log(data.title)
JS
~~~

`Session(html, source, width, height)` takes HTML directly with `new`. `observe()` and `extract(fields)` share the current snapshot. An action that refreshes the scene invalidates earlier refs. `page.frame.png()` materializes pixels on first use. Save the old frame before acting to compare snapshots. `run(source, { viewport, fields, click, expect, capture: true })` returns a PNG buffer in `png` and the observation, including warnings. Viewports default to 1280 × 800 and accept integer dimensions from 1 to 4096. `scrape(source, fields)` and `crawl(source, fields, options)` are source-only shortcuts. See [examples/job.json](examples/job.json) for the job shape.

### Crawl and resume

~~~sh
node cli.mjs crawl examples/directory.html --job examples/fields.json --checkpoint demo.checkpoint.json --batch 1
node cli.mjs crawl examples/directory.html --job examples/fields.json --checkpoint demo.checkpoint.json --resume
~~~

The first call leaves one pending page. The second reads the archive, ignores the link back to the index, and completes with two page records covering five sample packages. File links are limited to HTML files in the starting directory and its subdirectories after symlink resolution. HTTP(S) sources are restricted to their initial origin, redirects are refused and subsequent page requests are spaced by at least 500 ms. Resolve links from the supplied URL and the first base tag. The crawler removes URL fragments, preserves query strings, and compares exact URL bytes. Scope and depth exclusions are counted. Page-budget truncation and failed fields make a result incomplete.

Defaults are ten pages, depth three and links matched by a[href]. Set --pages, --depth, --link and --batch as needed. Up to 1,000 URLs are supported. Use only one writer per checkpoint. Completed pages, failures and the frontier are saved in a single JSON checkpoint after each page. A failure is recorded, not automatically retried. Reuse the same schema, entry point, link selector and crawl limits when resuming. The whole checkpoint is rewritten each time. Use small workloads and protect checkpoint files as potentially sensitive.

### Field extraction

A single string means one CSS match. A field object accepts selector, all and a limited attr such as href or datetime. The example schemas are in examples/. Missing, ambiguous, incomplete repeated values and field byte limits produce explicit errors. Evidence contains the snapshot ID, selector, requested attribute and matched indices. The top-level source and timestamp apply to all fields. A digest is an identifier, not an archived copy of the page.

Plain CLI `extract` (without a viewport, output file or waitFor) and `crawl` skip loading Canvas and the CSS parser. They use DOM text content and may include hidden content. Scripts are inert. Inputs are UTF-8, up to 4 MiB per document and 2 MiB per text node, 100,000 parsed nodes and depth 80. An extraction has a 256 KiB value budget. Use trusted, authorized targets only. For example, this reads a public index without running JavaScript.

~~~sh
node cli.mjs extract https://www.w3.org/TR/ --job examples/headings.json
~~~

### Agent protocol

~~~sh
node cli.mjs mcp examples/directory.html
~~~

The stdio MCP server is bound to one operator-selected page. Use absolute paths for the CLI and input when configuring a client. It does not give the agent a filesystem picker, arbitrary navigation or an evaluator.

A typical client configuration uses absolute paths. Replace `/path/to/vein` twice.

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

1. Call observe with an empty object. Use the reference for the actionable Categories button.
2. Call act with that ref and expect set to the object in examples/job.json. The status should be verified. The previous reference now returns stale_ref.
3. Call extract with the fields object from the job. Check its snapshot against the action result.
4. Call capture for a PNG from the same session.

Vein actions are limited to declarative button popovers. Center-point hit testing rejects covered and offscreen targets. Verification checks the requested target and, if requested, its edge alignment and vertical gap within one CSS pixel. No expectation gives an unverified status. This does not prove an arbitrary application transaction succeeded.

### Backends and troubleshooting

- `VEIN_BACKEND=auto` prefers a local shared library when present. A missing build selects `runtime/vein.wasm`. A broken or stale native build reports an error. Use `VEIN_BACKEND=wasm node cli.mjs doctor` to isolate it or rebuild and try `VEIN_BACKEND=native node cli.mjs doctor`.
- Missing Canvas bindings usually mean the install omitted optional platform packages. Reinstall with `npm ci --include=optional --ignore-scripts` on the target machine.
- `EEXIST` protects existing captures and checkpoints. Choose a new path or resume a matching checkpoint. On `stale_ref` call observe again. A missing field may require JavaScript. Inspect `warnings` and the original HTML.
- The MCP command waits for a client on stdio. The doctor command prints a one-shot check instead.

## Engine boundary

| Layer | Implemented here |
|---|---|
| Blood | Layout of a block stack, wrapping row flex, single-line column flex and grid with column spans, text wrapping, CPU box paint, tile damage, simple named CSS anchors, hit testing, verification, whitespace normalization, field validation and URL admission |
| Node host | CLI, MCP, network and file I/O, HTML parsing through parse5 and LinkeDOM, CSS parsing through css-tree, reduced cascade, text measurement and glyphs through Canvas, evidence, checkpoint orchestration |
| Web demo | The same Blood exports compiled to WASM, with the browser supplying parsing and canvas APIs. The package directory example has four viewport widths, two toolbar layouts and a featured card spanning the grid. |

Vein always uses its own renderer. The comparison suite opens local fixtures independently in Chromium and Firefox.

### CSS coverage

- Inline styles and style blocks support a subset of selectors, specificity, `!important`, `:root`, inherited case-sensitive custom properties and nested `var()` fallbacks. Media conditions cover screen/all, min/max/exact width or height (px, em, rem), orientation, conjunctions and comma lists.
- Block flow uses integer CSS pixels, positive sibling margin collapse, padding, horizontal auto margins, content/border boxes and min/max constraints. Lengths include px, em, rem, viewport units, horizontal percentages through 100% and simple `calc(50% - 1rem)` widths. Rectangular `overflow:hidden` and `clip` apply to painting and hit tests.
- Flex supports rows and single-line columns, including reversed directions. Use `flex`, `flex-flow`, grow, scaled shrink, gaps, auto margins and alignment. Rows support `wrap` and `wrap-reverse`. Column wrapping and nonzero percentage column bases produce warnings.
- Grid places items in row-major order without filling earlier holes. Use `grid-column: span 2`, `grid-column: 1 / -1` or the start and end longhands within the explicit columns. An item that cannot fit the remaining columns moves to the next row. Unsupported column placements warn and fall back to a single automatic cell.
- Each grid axis accepts up to 128 explicit tracks with fixed lengths, percentages through 100%, fractions, mixed numeric `repeat()` lists and `minmax(0,1fr)`. Rows also accept `auto`. Fractional and percentage rows require a definite grid height. Extra rows size to content by default. To cycle their sizes, set a list such as `grid-auto-rows: 2rem 48px`. Common alignment keywords, `place-items` and `place-self` are supported.
- Intrinsic sizes, nested alignment after stretching, inline flow, typography, stacking and rounded clipping are approximate. Grid row placement and row spans, named lines, implicit columns, percentage element heights, scrolling, external styles, image rendering, page scripting and an event loop remain unsupported. Warnings flag many unsupported features but cannot establish conformance.

Rendering caps scenes at 4,096 visited nodes and 65,536 words. The Blood ABI validates nesting, word ranges and track offsets, limits flex redistribution to 64 passes and rejects excessive paint work. Layout uses integer boxes and 1/64 px text advances. See [the layout implementation](src/layout.blood) and [record encoder](lib/geometry.mjs).

### Build and test

For the native library use [Blood 0.0.27](https://github.com/anomalyco/blood/releases/tag/v0.0.27), Clang 16+ and wasm-ld. The [Linux workflow](.github/workflows/development.yml) pins the archive checksum and sets `BLOOD_CPU=generic`. With a production install, `npm run build:core` builds both Blood targets. For the offline playground only, use a full install and `npm run playground`, then open `build/demo.html` locally. At 900 px, check **Feature first card** to change from two columns to three. The first card should expand from 441 px to 900 px. Choose 390 px to switch to a single 358 px column. Open Categories and check **Stack toolbar** to change to column flex. The top-left coordinates should move while the menu keeps its 8 px gap. **Copy HTML** includes the active CSS.

~~~sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
npm run test:wasm
npm run test:production
~~~

The core build produces a native static archive, shared library, C header and WebAssembly module. The full build adds the offline demo. The default tests skip browser comparisons. After a Blood change, inspect the WASM imports, exports and parity results, then copy the reviewed build to `runtime/vein.wasm`. The full gate compares these files byte for byte and uses Playwright for comparisons and website checks. Set PLAYWRIGHT_BROWSERS_PATH if using a custom browser cache.

~~~sh
./node_modules/.bin/playwright install chromium --only-shell
./node_modules/.bin/playwright install firefox
npm run gate
~~~

Use trusted fixtures for browser comparisons. Crawl only sources you have permission to read, with appropriate site limits. This development build has no robots.txt policy engine, anti-abuse service controls, secret store or hosted workers. Credentials should never be placed in sources or jobs.

### Release checks

Run `npm run gate` on the candidate revision before creating an engine prerelease. The gate requires the external browser binaries and includes the static site tests. The public release workflow assembles the site from the committed WebAssembly module, tests it with Chromium and deploys only static assets to the existing Cloudflare project. The npm package remains private.

The source is for evaluation. The [benchmark report](BENCHMARKS.md) describes specific workloads and their limitations.
