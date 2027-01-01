# Verification report

## 0.2 development

Linux x64, Node 26.8.1, Blood 0.0.27, Clang and wasm-ld 19.1.7, Playwright 1.66.1. The development build restored all nine supplied source blob prefixes in cloud commit `1edbcf9` (identical tree at `96990d0` on the development branch). The bundled module was rebuilt from source. It has zero imports, all ten Vein exports and SHA-256 `c385044120ed7f92a2049a8971b3c6c5d0400381d5b01b53cf7e2b735bfd7471`.

| Check | Result |
|---|---|
| `npm run test:repro` | Two builds in the same Linux checkout produced [identical SHA-256 hashes](evidence/repeat-build.json) for the static archive, shared library, C header, WASM, offline playground and inspector. |
| `npm run test:stress` | 3,000 sessions per backend. Checked resizes, stale references and delayed PNGs. [Native](evidence/stress-native.json) and [WASM](evidence/stress-wasm.json) samples include post-GC heap, array buffer and RSS measurements. |
| `npm run build` | Native static and shared libraries, C header, WASM and offline playground built. Blood check and lint clean. |
| `BLOOD_NO_VERDICT_CACHE=1 blood test --release --engine native` in `src` | 21 executed, 21 passed |
| `npm test` and `npm run test:wasm` | 85 passed per run, 8 opt-in browser checks skipped per run |
| `npm run test:reader` | 3 passed on Linux. Includes transport rejection, text normalization, PNG dimensions, wrapping, clipping and overwrite protection. |
| `npm run gate` | 93 passed, zero skips. Bundled module identical to build. [Gate log](evidence/gate-development.txt) |
| `VEIN_REFERENCE=1 VEIN_BACKEND=wasm node --test --test-name-pattern="responsive layout differential" tests/reference.test.mjs` | Both browsers passed using the bundled WASM for Node layout. |
| `npm run test:production` | Clean install without dev dependencies or build outputs. WASM doctor, Node API, CLI verification, three-width inspection, playground replay, PNG and two-page crawl passed. Plain extraction also passed with Canvas, css-tree and Koffi imports blocked. The installed API observed and hit-tested a fixed button with Canvas blocked. |
| `node tools/site.mjs` and `node tools/site-test.mjs` | Chromium and Firefox passed normal and reduced motion, six viewport widths, quickstarts, copy, navigation, downloadable benchmark data, responsive playground, three-column card spans, toolbar stacking, anchor verification, shared layout links, restored menu pixels, responsive guide navigation, scaled target outlines, HTML copy and PNG download. |

The stress test sampled the worker every 500 sessions. From the first to the last sample, JavaScript heap grew by 184 KiB native and 56 KiB WASM. Array buffer bytes fell by five bytes on each backend. Process RSS rose from 127.8 to 168.3 MiB native and from 134.5 to 184.6 MiB WASM. The checks bound retained heap and buffers. They do not establish a bound on process RSS. The [development workflow](.github/workflows/development.yml) also defines clean production-install jobs for macOS and Windows.

The [cold navigation comparison](BENCHMARKS.md#cold-navigation-and-viewport-checks-at-db53512) checked 23,928 warm requests across two revisions and two backends. Each of the 24 workers also verified its first request separately. Standalone viewport tests compare invalid inputs with the strict job schema, reject them before opening a missing file and check that later edits to the caller's options cannot change an in-flight request. A plain HTTP test blocks imports of HTTPS, zlib, Zod and Canvas while observing fixed-size controls. Separate loopback checks on both backends rejected an untrusted TLS certificate and redirects, then read plain, gzip and stacked gzip/Brotli responses with a temporary local trust root.

The [high-resolution export comparison](BENCHMARKS.md#high-resolution-png-exports-at-493944c) used 16 workers across two revisions and two backends. Each worker checked the dimensions and hashes of 12 distinct images, read the last image 12 more times and revisited all 12 frames. Additional tests edit the returned buffers and the exposed canvas independently. An image above the 256 KiB cache limit also reproduced the original pixels after the document changed and the temporary staging buffer was released.

Document tests check all six exports from one response, link resolution, code fences, source limits and file overwrite protection. PNG pixel checks and PDF page bounds verify that full-page capture preserves the original viewport and clips overflowing children. HTTP and MCP tests open a popover, correlate exports to the observed snapshot and exercise both binary formats. The local server rejects requests with an invalid token, browser origin, excessive body size or a replacement source. The isolated production install checks Markdown and links without loading the renderer and also writes a PDF.

An additional comparison with `21ded4e` matched element boxes, warnings and PNG bytes on 56 documents per backend. The inputs were the directory and archive examples and 54 combinations of alignment, width, box sizing and block, flex or grid layout. A separate HTTPS loopback check read ten responses with a temporary locally trusted certificate.

The paired [reflow](BENCHMARKS.md#reflow-at-5c96a7a) and [retention](BENCHMARKS.md#long-pages-at-55fc70c) runs checked 31,904 warm loopback pages. The retention experiment produced 384 PNGs from 24 distinct inputs across two backends and two builds. Every corresponding SHA-256 digest matched. A separate pixel test resizes a 60,000-word underlined paragraph and compares both retained frames to shorter reference pages.

Checkpoint tests inject malformed JSON, missing and duplicate URLs, invalid depths and counters, and mismatched evidence. They verify rejection leaves the saved bytes intact and a restored copy resumes. Additional tests cover misleading media types, HTTP upgrades, oversized URL rejection, disabled fieldsets, pointer event inheritance, the exact 256-control boundary, independent observation copies and rollback after a failed control-name read.

Responsive tests compare all element boxes and PNG bytes across width changes on a 120-card directory. They also cover edits to text, fonts, selectors and inherited variables, budget enforcement, stale control references, open popovers and failed layout rollback. A loopback CLI test counts one request for three widths. MCP tests check the resized PNG dimensions and confirm that an isolated doctor call leaves the current snapshot and control references intact. Text normalization tests compare short labels, every ASCII code point and malformed UTF-16 against Blood WASM.

Placement checks cover both alignment edges, signed offsets, exact and per-axis tolerances, and rejection of incomplete expectations before a click. Browser tests compare the downloaded PNG with the original canvas while the target outline is visible.

The [playground tests](tests/playground.test.mjs) exercise 48 combinations of width, toolbar, grid and menu settings. The production install replays the 390 px example with a verified menu and a deliberately misplaced menu, checks exit codes and verifies that an existing PNG survives an attempted overwrite.

The browser differential covers 108 CSS fixtures at 360 and 800 px, with four or five rectangles per fixture and a one-pixel tolerance on each coordinate. The 82 new combinations exercise row alignment inside flex and grid parents, intrinsic keywords, auto margins, reversed wrapping and every supported line distribution. These include reverse wrapping, single-line columns, explicit and repeating implicit grid rows, percentage tracks, numbered columns, column spans, track lists with mixed repeats, auto margins and responsive lengths. Separate tests cover the anchor regression, registry and script-generated content. ABI tests cover invalid nesting, word ranges, aliasing, oversized arithmetic, large rows, fractional tracks, invalid placement pairs, truncated row patterns and incremental pixel parity. Nested grid tests check hit targets and pixels inside spanned columns and across gutters. Network tests cover split UTF-8, stacked compression, oversized decoded responses, truncated bodies, cancellation, forbidden ports and redirect refusal. Snapshot tests compare fixed and automatic text layout, cover an oversized grid span, check clipping after DOM mutation and verify that PNG exports preserve older frames and caller-owned canvases. See [the benchmark report](BENCHMARKS.md) for the distinct 997-page loopback trials. The 1,000-page local-file crawler test uses the standard crawler.

## Historical published alpha

Engine alpha 0.1.0-alpha.2. Tested on an Apple M2, macOS 26.6.2, Node 26.8.1, Blood 0.0.27, and Playwright 1.66.1. The gate ran after copying source to a fresh directory and installing the lockfile. The site checks run separately from the 23 engine checks.

| Check | Result |
|---|---|
| Blood check and lint | Passed, zero lint findings |
| Blood unit tests | 8 passed, 0 skipped |
| Native, workflow, CLI, browser and MCP checks | 23 passed, 0 skipped |
| Core build without development dependencies | `npm ci --omit=dev --ignore-scripts` and `npm run build:core` succeeded. All 17 native and workflow checks passed again with Playwright and parent-directory imports blocked. |
| Browser geometry comparison | Eight selected rectangles on two fixtures, checked against Chromium and Firefox within 1 CSS pixel per coordinate |
| Crawl | 1,000 generated local pages, 1,000 unique records and 2,999 duplicate candidates suppressed |
| Checkpoint | A separate two-page run paused and resumed in another process with no duplicate result. Changed configuration refused. |
| Dynamic page | The same static heading appeared in all three engines. Chromium and Firefox also displayed two script-generated items. Vein kept scripts inert and reported the missing field. |
| Offline interactive demo | Tested in Chromium and Firefox offline, including click coordinates, viewport change, regression rejection, close and narrow layout |

The menu reproduction measured (536, 297) for the top-left of the panel. That is the expected position for this specific fixture. The negative test rejects (0, 0). The original visual issue involved an anchored menu in GitHub. This result does not establish compatibility with the full GitHub application.

Two live HTML reads, separate from the repeatable suite, extracted the title and heading of IANA’s example domain information page and the W3C standards index. A separate request for example.com returned no static h1 or link. Vein flagged those fields as missing. Running JavaScript on live sites in Vein remains outstanding.

See [gate output](evidence/gate.txt), [verified action](evidence/action.json), [PNG](evidence/verified.png), [crawl results](evidence/crawl.json), [IANA](evidence/iana-live.json) and [W3C](evidence/w3-live.json). Local fixture source paths in the two saved JSON examples are relative for portability. No benchmark superiority, production reliability or full protocol compatibility has been established.
