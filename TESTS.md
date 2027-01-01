# Verification report

## 0.2 development

Linux x64, Node 26.8.1, Blood 0.0.27, Clang and wasm-ld 19.1.7, Playwright 1.66.1. The development build restored all nine supplied source blob prefixes in cloud commit `1edbcf9` (identical tree at `96990d0` on the development branch). The bundled module was rebuilt from source. It has zero imports, all ten Vein exports and SHA-256 `26fcb816db5b6522e8e3dbb78ef5d1a13cd842628e7efa20407a8c7126c2951c`.

| Check | Result |
|---|---|
| `npm run build` | Native static and shared libraries, C header, WASM and offline playground built. Blood check and lint clean. |
| `BLOOD_NO_VERDICT_CACHE=1 blood test --release --engine native` in `src` | 19 executed, 19 passed |
| `npm test` and `npm run test:wasm` | 71 passed per run, 8 opt-in browser checks skipped per run |
| `npm run gate` | 79 passed, zero skips. Bundled module identical to build. [Gate log](evidence/gate-development.txt) |
| `VEIN_REFERENCE=1 VEIN_BACKEND=wasm node --test --test-name-pattern="responsive layout differential" tests/reference.test.mjs` | Both browsers passed using the bundled WASM for Node layout. |
| `npm run test:production` | Clean install without dev dependencies or build outputs. WASM doctor, Node API, CLI verification, three-width inspection, playground replay, PNG and two-page crawl passed. Plain extraction also passed with Canvas, css-tree and Koffi imports blocked. The installed API observed and hit-tested a fixed button with Canvas blocked. |
| `node tools/site.mjs` and `node tools/site-test.mjs` | Chromium and Firefox passed normal and reduced motion, six viewport widths, quickstarts, copy, navigation, downloadable benchmark data, responsive playground, three-column card spans, toolbar stacking, anchor verification, shared layout links, restored menu pixels, responsive guide navigation, scaled target outlines, HTML copy and PNG download. |

An additional comparison with `21ded4e` matched element boxes, warnings and PNG bytes on 56 documents per backend. The inputs were the directory and archive examples and 54 combinations of alignment, width, box sizing and block, flex or grid layout. A separate HTTPS loopback check read ten responses with a temporary locally trusted certificate.

The paired [reflow](BENCHMARKS.md#reflow-at-5c96a7a) and [retention](BENCHMARKS.md#long-pages-at-55fc70c) runs checked 31,904 warm loopback pages. The retention experiment produced 384 PNGs from 24 distinct inputs across two backends and two builds. Every corresponding SHA-256 digest matched. A separate pixel test resizes a 60,000-word underlined paragraph and compares both retained frames to shorter reference pages.

Checkpoint tests inject malformed JSON, missing and duplicate URLs, invalid depths and counters, and mismatched evidence. They verify rejection leaves the saved bytes intact and a restored copy resumes. Additional tests cover misleading media types, HTTP upgrades, oversized URL rejection, disabled fieldsets, pointer event inheritance, the exact 256-control boundary, independent observation copies and rollback after a failed control-name read.

Responsive tests compare all element boxes and PNG bytes across width changes on a 120-card directory. They also cover edits to text, fonts, selectors and inherited variables, budget enforcement, stale control references, open popovers and failed layout rollback. A loopback CLI test counts one request for three widths. MCP tests check the resized PNG dimensions. Text normalization tests compare short labels, every ASCII code point and malformed UTF-16 against Blood WASM.

Placement checks cover both alignment edges, signed offsets, exact and per-axis tolerances, and rejection of incomplete expectations before a click. Browser tests compare the downloaded PNG with the original canvas while the target outline is visible.

The [playground tests](tests/playground.test.mjs) exercise 48 combinations of width, toolbar, grid and menu settings. The production install replays the 390 px example with a verified menu and a deliberately misplaced menu, checks exit codes and verifies that an existing PNG survives an attempted overwrite.

The browser differential covers 26 CSS fixtures at 360 and 800 px, with five rectangles per fixture and a one-pixel tolerance on each coordinate. These include reverse wrapping, single-line columns, explicit and repeating implicit grid rows, percentage tracks, numbered columns, column spans, track lists with mixed repeats, auto margins and responsive lengths. Separate tests cover the anchor regression, registry and script-generated content. ABI tests cover invalid nesting, word ranges, aliasing, oversized arithmetic, large rows, fractional tracks, invalid placement pairs, truncated row patterns and incremental pixel parity. Nested grid tests check hit targets and pixels inside spanned columns and across gutters. Network tests cover split UTF-8, stacked compression, oversized decoded responses, truncated bodies, cancellation, forbidden ports and redirect refusal. Snapshot tests compare fixed and automatic text layout, cover an oversized grid span, check clipping after DOM mutation and verify that PNG exports preserve older frames and caller-owned canvases. See [the benchmark report](BENCHMARKS.md) for the distinct 997-page loopback trials. The 1,000-page local-file crawler test uses the standard crawler.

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
