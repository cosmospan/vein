[![Vein — A browser engine for agents and humans](site/cover.png)](https://vein.cosmospan.com/)

# Vein · Browser engine alpha

[Website](https://vein.cosmospan.com/) · [Interactive playground](https://vein.cosmospan.com/playground/) · [Engine release](https://github.com/cosmospan/vein/releases/tag/v0.1.0-alpha.2) · [Test report](TESTS.md)

Vein is an independent browser engine for agents and humans. Its rendering core is written in Blood and runs without an installed browser. Inspect a page, verify where a menu opened, or extract a dataset with field-level evidence. Blood handles layout, CPU box painting, hit testing and validation. A Node host supplies HTML and CSS parsing, text rendering and networking.

**Try it first.** Open the [playground](https://vein.cosmospan.com/playground/), click **Categories**, then check how the menu follows its button when the viewport changes. The regression control checks an intentionally misplaced menu. The offline demo on the engine release runs entirely on your machine.

This is an early engine with a limited HTML and CSS subset. Native page scripts stay inert. See [engine boundaries](#engine-boundary) before choosing a workload.

## Use the CLI

The tested setup is Apple Silicon, Node 26.8.1, Blood 0.0.27 and LLVM 22. Clone the engine source and build locally. Use a fresh output filename for each capture.

~~~sh
git clone --branch v0.1.0-alpha.2 --depth 1 https://github.com/cosmospan/vein.git
cd vein
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
npm run build:core
node cli.mjs observe examples/directory.html
node cli.mjs run examples/directory.html --job examples/job.json --out frame.png
node cli.mjs extract examples/directory.html --job examples/fields.json
node cli.mjs render examples/overlay.html --out anchor.png
~~~

Use the launcher through Node. The CLI emits JSON. A nonzero exit indicates a command error (1) or an incomplete extraction, failed verification or unverified action (2). A deliberately paused crawl returns 0 with finished=false. Always inspect the action status separately from extraction completeness.

### Crawl and resume

~~~sh
node cli.mjs crawl examples/directory.html --job examples/fields.json --checkpoint demo.checkpoint.json --batch 1
node cli.mjs crawl examples/directory.html --job examples/fields.json --checkpoint demo.checkpoint.json --resume
~~~

The first call leaves one pending page. The second reads the archive, ignores the link back to the index, and completes with two page records covering five sample packages. File links are limited to HTML files in the starting directory and its subdirectories after symlink resolution. HTTP(S) sources are restricted to their initial origin, redirects are refused and subsequent page requests are spaced by at least 500 ms. Resolve links from the supplied URL and the first base tag. The crawler removes URL fragments, preserves query strings, and compares exact URL bytes. Scope and depth exclusions are counted. Page-budget truncation and failed fields make a result incomplete.

Defaults are ten pages, depth three and links matched by a[href]. Set --pages, --depth, --link and --batch as needed. Up to 1,000 URLs are supported. Use only one writer per checkpoint. Completed pages, failures and the frontier are saved in a single JSON checkpoint after each page. A failure is recorded, not automatically retried. Reuse the same schema, entry point, link selector and crawl limits when resuming. The whole checkpoint is rewritten each time. Use small workloads and protect checkpoint files as potentially sensitive.

### Field extraction

A single string means one CSS match. A field object accepts selector, all and a limited attr such as href or datetime. The example schemas are in examples/. Missing, ambiguous, incomplete repeated values and field byte limits produce explicit errors. Evidence contains the snapshot ID, selector, requested attribute and matched indices. The top-level source and timestamp apply to all fields. A digest is an identifier, not an archived copy of the page.

Static extract and crawl skip rendering, use DOM text content and may include hidden content. Scripts are inert. Inputs are UTF-8, up to 2 MiB, 100,000 parsed nodes and depth 80. An extraction has a 256 KiB value budget. Use trusted, authorized targets only. For example, this reads a public index without running JavaScript.

~~~sh
node cli.mjs extract https://www.w3.org/TR/ --job examples/headings.json
~~~

### Agent protocol

~~~sh
node cli.mjs mcp examples/directory.html
~~~

The stdio MCP server is bound to one operator-selected page. Use absolute paths for the CLI and input when configuring a client. It does not give the agent a filesystem picker, arbitrary navigation or an evaluator.

1. Call observe with an empty object. Use the reference for the actionable Categories button.
2. Call act with that ref and expect set to the object in examples/job.json. The status should be verified. The previous reference now returns stale_ref.
3. Call extract with the fields object from the job. Check its snapshot against the action result.
4. Call capture for a PNG from the same session.

Native actions are limited to declarative button popovers. Center-point hit testing rejects covered and offscreen targets. Verification checks the requested target and, if requested, its edge alignment and vertical gap within one CSS pixel. No expectation gives an unverified status. This does not prove an arbitrary application transaction succeeded.

## Engine boundary

| Layer | Implemented here |
|---|---|
| Blood | Layout of a block stack, simplified row flex and equal-width grid, text wrapping, CPU box paint, tile damage, simple named CSS anchors, hit testing, verification, whitespace normalization, field validation and URL admission |
| Node host | CLI, MCP, network and file I/O, HTML parsing through parse5 and LinkeDOM, CSS parsing through css-tree, reduced cascade, text measurement and glyphs through Canvas, evidence, checkpoint orchestration |
| Web demo | The same Blood exports compiled to WASM, with the browser supplying parsing and canvas APIs. A fixed example and three viewport widths are available. |

Vein always uses its own renderer. The comparison suite opens local fixtures independently in Chromium and Firefox.

The native scene currently has a 4,096-node layout budget. Expect differences for inline flow, mixed text, margins, selectors, percentages, stacking, unsupported CSS, complex typography and scrolling. Images, media, external styles, JavaScript execution and a full web event loop are absent in the independent renderer. Some unsupported styles are ignored without a warning. The tile painter supports damage tracking, while this preview rebuilds each scene on input.

### Build and test

~~~sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
~~~

The core build produces a native static archive, shared library, C header and WebAssembly module. The full build adds the offline demo. The default tests skip browser comparisons. The full gate uses Playwright for comparisons and website checks. Set PLAYWRIGHT_BROWSERS_PATH if using a custom browser cache.

~~~sh
./node_modules/.bin/playwright install chromium --only-shell
./node_modules/.bin/playwright install firefox
npm run gate
~~~

Use trusted fixtures for browser comparisons. Crawl only sources you have permission to read, with appropriate site limits. This alpha has no robots.txt policy engine, anti-abuse service controls, secret store or hosted workers. Credentials should never be placed in sources or jobs.

### Release checks

Run `npm run gate` on the candidate revision before creating an engine prerelease. The gate requires the external browser binaries and includes the static site tests. The public release workflow assembles the site from the committed WebAssembly module, tests it with Chromium and deploys only static assets to the existing Cloudflare project. The npm package remains private.

The source is for evaluation. Production readiness, broad compatibility and performance advantages have yet to be demonstrated.
