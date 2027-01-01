[![Vein — A browser engine for AI agents](docs/vein.png)](https://vein.cosmospan.com/)

<p align="center">
  <a href="https://vein.cosmospan.com/#engine"><strong>Run a live example</strong></a> &nbsp;·&nbsp;
  <a href="https://vein.cosmospan.com/playground/">Playground</a> &nbsp;·&nbsp;
  <a href="https://vein.cosmospan.com/docs/">Developer guide</a> &nbsp;·&nbsp;
  <a href="BENCHMARKS.md">Benchmarks</a> &nbsp;·&nbsp;
  <a href="TESTS.md">Test report</a>
</p>

**Vein turns static HTML into a page an agent can inspect.** Find a control, open a declarative popover, and check where it landed. Extracted fields include the selector, matched indices, and snapshot ID so you can trace each value back to the page.

The [Blood](https://blood-lang.org/) core runs natively or through bundled WebAssembly. Node.js handles parsing, fonts, and I/O. Page scripts stay inactive.

> **0.2.0-beta.1** · Registry publication is pending. The [GitHub alpha](https://github.com/cosmospan/vein/releases/tag/v0.1.0-alpha.2) is an earlier build.

Vein is licensed under the [Apache License 2.0](LICENSE). You can modify, redistribute and sell it under those terms. When distributing a derivative, include a copy of the license, mark changed files and retain applicable notices, including the attribution in [NOTICE](NOTICE). Third-party components retain their own licenses.

## Try the npm package

Run the following from a fresh terminal with Git and Node.js 26. It creates separate source and consumer directories.

~~~sh
git clone --depth 1 https://github.com/cosmospan/vein.git
cd vein
npm ci --ignore-scripts
npm run pack:beta
mkdir ../vein-client
cd ../vein-client
npm init -y
npm install ../vein/build/npm/vein-engine-0.2.0-beta.1.tgz
npx vein doctor
~~~

Once the beta is on npm, install it with `npm install vein-engine@beta`. For a one-off diagnostic, run `npx --yes vein-engine@beta doctor`. The package includes TypeScript declarations. Save this example as `inspect.mjs` in your project and run `node inspect.mjs`.

~~~js
import { Session } from 'vein-engine'

const page = new Session('<h1>Catalog</h1><a href="/items">Items</a>')
console.log(page.read(['markdown', 'links']).data)
~~~

The examples below use repository fixtures. See the [npm guide](docs/npm.md) for installed CLI commands and MCP configuration.

## Verify your first click

Install with Git and npm. The bundled build needs no compiler or browser download.

~~~sh
git clone --depth 1 https://github.com/cosmospan/vein.git
cd vein
npm ci --omit=dev --ignore-scripts
node cli.mjs doctor
node cli.mjs run examples/directory.html --job examples/job.json --out frame.png
~~~

On a clean checkout, `doctor` reports `"backend":"wasm"` and checks layout, resizing, hit testing and PNG export. The [job](examples/job.json) opens **Categories**, extracts four packages, and saves the frame. Use a new filename for each capture.

[![The captured package directory and a JSON excerpt showing the verified Categories menu and extracted fields](docs/verification.png)](examples/job.json)

The button ends at **y = 216**. The menu starts at **y = 224**. Their right edges meet at **x = 1160**. That satisfies the requested 8 px gap and right alignment.

Check `action.status` for placement and `complete` for extraction. In this example, `action.placement.delta` is `[0, 0]` because the menu landed exactly on target. [Inspect a failed placement](https://vein.cosmospan.com/playground/#width=390&stack=1&feature=1&menu=origin) to see the expected position and the correction in pixels.

## Read fields from Node.js

When all you need is text or an attribute, `scrape` reads the source DOM without computing layout. Run this from the checkout.

~~~sh
node --input-type=module <<'JS'
import { scrape } from './index.mjs'

const page = await scrape('examples/directory.html', {
  packages: { selector: 'article h2', all: true },
  archive: { selector: 'a', attr: 'href' }
})

if (!page.complete) throw Error(JSON.stringify(page.errors))
console.log(page.data.packages)
console.log(page.evidence.archive)
JS
~~~

The first line lists **Viewport**, **Waypoint**, **Ledger**, and **Palette**. The second identifies the link that supplied `archive.html`.

## Choose an interface

| Task | Entry point | Guide |
| --- | --- | --- |
| Reproduce a [mobile layout](https://vein.cosmospan.com/playground/#width=390&stack=1&feature=1&menu=open) | `node examples/replay.mjs "#width=390&stack=1&feature=1&menu=open"` | [Playground replay](docs/guide.md#playground-replay) |
| Check multiple widths in one load | `node cli.mjs viewports examples/directory.html --width 900,1280` | [Compare viewports](docs/guide.md#compare-viewports) |
| Diagnose a failed click | `action.placement.delta` | [Placement checks](docs/guide.md#placement-checks) |
| Inspect a page or save a PNG | `node cli.mjs --help` | [CLI commands](docs/guide.md#cli) |
| Export Markdown, links or tables | `node cli.mjs markdown examples/directory.html` | [Document formats](docs/guide.md#document-exports) |
| Save a full-page PDF | `node cli.mjs pdf examples/directory.html --full-page --out directory.pdf` | [Capture options](docs/guide.md#document-exports) |
| Render a list of trusted pages | `node cli.mjs batch examples/sources.json` | [Batch requests](docs/guide.md#batch-requests) |
| Connect a local HTTP client | `node cli.mjs serve examples/directory.html` | [HTTP session](docs/guide.md#local-http-session) |
| Keep a session across actions | `openSession()` | [Node API](docs/guide.md#node-api) |
| Give an agent access to one page | `node cli.mjs mcp examples/directory.html` | [MCP configuration](docs/guide.md#mcp) |
| Resume a batch of pages | `crawl()` or `node cli.mjs crawl` | [Checkpoints and scope](docs/guide.md#crawl-and-resume) |
| Build the native library | `npm run build:core` | [Toolchain and tests](docs/guide.md#build-and-test) |

## What Vein renders

Vein supports block flow, intrinsic widths, flex, grid, responsive styles, and a subset of CSS anchors. The renderer paints boxes and text on demand. Source reads can include hidden content. Use a rendered session for visibility and hit testing.

Vein does not run page JavaScript, fetch external stylesheets or images, or scroll. Actions currently support declarative button popovers. A verified action confirms the requested placement. See [CSS coverage](docs/guide.md#css-coverage) and [runtime diagnostics](docs/guide.md#backends-and-troubleshooting).

## Inside the engine

[Layout](src/layout.blood) · [Painting](src/paint.blood) · [Hit testing and verification](src/agent.blood) · [Field evidence](lib/fields.mjs) · [WebAssembly](runtime/vein.wasm)

## Measure performance

Use `npm run bench:service` for warm PNG and Markdown throughput. The [paired HTTP results](BENCHMARKS.md#warm-http-service) cover 32 static pages at one and 16 concurrent requests. The [cold startup comparison](BENCHMARKS.md#cold-cli-startup) includes process launch and font loading.

The [997-page navigation comparison](BENCHMARKS.md#checked-navigation-at-587ad3f) reports throughput, tail latency and process-tree RSS for Vein and Blood Browser. The [Linux reading view](docs/guide.md#linux-reading-view) has a separate [cold screenshot benchmark](BENCHMARKS.md#cold-reader-screenshots) for unstyled documents.

Run `BENCH_VIEWPORTS=1 npm run bench` to measure a fresh CLI process checking three widths. In [six paired trials](BENCHMARKS.md#cold-navigation-and-viewport-checks-at-db53512), median time to the first verified loopback page fell from 328 to 224 ms native and 328 to 268 ms WASM. Warm native throughput fell 5%, and standalone extraction took longer on both backends.

For screenshot workloads, run `BENCH_PNG=1 npm run bench`. In a [12-page export test](BENCHMARKS.md#high-resolution-png-exports-at-493944c) at 2560 × 1440, median peak process-tree RSS fell from 535 to 199 MiB native and 549 to 205 MiB WASM. All 12 PNGs matched the earlier build. Each fit the 256 KiB cache for large frames.

An earlier [997-page loopback comparison](BENCHMARKS.md#fixed-height-navigation-at-de155a0) measured 1,097 pages/s native and 969 pages/s WASM on a fixed-height link fixture. Each page had to return the expected text, next link and geometry. The two runs include browser connection overhead for external clients.

With 24 long pages open, additional JavaScript heap fell from **30.6 to 8.3 MiB native** and **30.3 to 8.2 MiB WASM**. All delayed PNG exports matched the previous build. These four-round medians compare `055266f` and `55fc70c` on a shared Linux host. Cold navigation took longer on both backends. See the [memory and latency report](BENCHMARKS.md#long-pages-at-55fc70c) for peak RSS, page sizes and raw results.

For a 120-card directory, a [separate comparison](BENCHMARKS.md#reflow-at-5c96a7a) measured warm resize p50 at 4.98 ms native and 3.94 ms WASM. It includes observation and checks every link rectangle.

In an earlier comparison on a shared Linux x64 host, three paired runs of a 997-page static loopback crawl gave these native medians. Every page had to return the expected text, link and rectangle.

| Link sizing | Warm pages/s · before → after | Peak RSS · before → after |
| --- | ---: | ---: |
| [Fixed height](evidence/performance.json) | 217 → 649 | 204 → 119 MiB |
| [Automatic height](evidence/flow.json) | 172 → 620 | 203 → 147 MiB |

The comparison covers development commits `21ded4e` and `23e64b1`. RSS includes the worker process tree. Warm timings exclude startup and PNG capture. The [full report](BENCHMARKS.md) includes first-load costs, slower operations, WASM and external clients.

Run `npm run bench` for the active backend or `BENCH_FIXTURE=flow npm run bench` for automatic height. Both print tables and write `build/bench.json`. Browser comparisons run only in tests.

Vein 0.2 is available for evaluation. Use trusted inputs and crawl only sources you have permission to read.
