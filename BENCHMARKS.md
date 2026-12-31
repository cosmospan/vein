# Static HTML benchmarks · 0.2 development

Run `npm run bench` in a checkout with production dependencies. It prints trial tables and writes `build/bench.json`. The default runs three independent Vein processes. Use `VEIN_BACKEND=wasm` for the bundled module or `VEIN_BACKEND=native` after `npm run build:core`. An unavailable explicit choice fails.

### What changed

On this machine the median warm crawl moved from **114.8 to 236.9 pages/s** for native Vein. Sampled peak tree RSS through the crawl dropped from **262.4 to 197.9 MiB**. Both new backends took longer to start than the baseline. The native build had lower capture latency than WASM. Compare the [three-run JSON](evidence/comparison.json) and [additional browser runs](evidence/external.json) before extrapolating.

A [later standalone check](evidence/standalone.json) with the final table formatter gave 176.7 pages/s and 199.1 MiB for native Vein across three more trials. This check overlapped the tail of site verification. The 236.9 figure is specific to the paired run. Neither number predicts throughput on another machine or a different site.

Layout now produces a scene and only rasterizes on first pixel access. Observation also defers hit buffers until needed. Other changes include a bounded cache of parsed CSS rules keyed by source and viewport, numeric font metrics reuse, direct control filtering and one-chunk response decoding. The comparison measures the combined change from `c2a4d74`, including new CSS work. It cannot attribute the gain to individual changes.

## Checked loopback navigation

Each row shows the median of the per-process measurements. Times are milliseconds. The last column is sampled peak tree RSS in MiB through completion of the crawl. Higher throughput and lower times or memory are preferable.

| Engine | Trials | Cold through first check | First load alone | Warm p50 | Warm p95 | Pages/s | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Vein native c2a4d74 | 3 | 880.7 | 116.4 | 6.19 | 20.89 | 114.8 | 262.4 |
| Vein native c4972a1 | 3 | 955.5 | 113.8 | 3.31 | 8.22 | 236.9 | 197.9 |
| Vein WASM c4972a1 | 3 | 1189.0 | 116.6 | 3.46 | 8.12 | 228.6 | 184.3 |
| Obscura 0.3.0 | 3 | 901.7 | 38.8 | 22.05 | 47.88 | 38.6 | 207.5 |
| Blood Browser 0.1.14 | 3 | 824.6 | 35.7 | 9.29 | 24.78 | 83.0 | 215.1 |
| Lightpanda 1.1.0-nightly.13976+bbe191a1a | 2 | 1222.9 | 33.8 | 18.86 | 37.62 | 47.0 | 192.9 |
| Chromium 161.0.8219.4 | 2 | 1108.5 | 211.0 | 43.05 | 107.29 | 19.4 | 567.3 |
| Firefox 162.0.1 | 2 | 3439.5 | 498.8 | 98.98 | 223.77 | 8.8 | 1202.3 |

The last three rows come from a separate two-round browser sweep using the same harness at `b8ae933`. Its two Obscura and Blood Browser runs are retained in the JSON and excluded from the three-round comparison. The browser sweep overlapped other development work. The three-round comparison ran sequentially without other project builds or browser tests. This shared Linux x64 cloud machine reported an AMD EPYC 9V74, a four-CPU quota, 16 GiB cgroup memory, kernel 6.18.64, Node 26.8.1, Playwright 1.66.1, Blood 0.0.27 with generic CPU and LLVM 19.1.7. Scheduling, GC, fonts, system caches and background load vary. Three runs give a small sample.

- The [server](tests/bench.mjs) binds to 127.0.0.1 on a random port. Every trial starts a fresh Node driver and engine. Order reverses on alternate rounds. Each process checks page 0 once, then follows 997 sequential links on the same connection pool or page. URLs are unique within a trial. The server returns identical no-store static HTML by index, with a small repeated inline stylesheet. No warm-up other than page 0.
- The [worker](tests/bench-worker.mjs) checks exact anchor text `Record i`, raw `href` of `/(i+1)` and rectangle `[12,12,160,32]` in a requested 1280 × 800 viewport for every load. A mismatch fails the trial and makes the command exit nonzero. It follows the returned href only after validation.
- Vein calls its guarded source reader, creates a full Session, queries the DOM and reads layout in process. Browser drivers use Playwright `newPage`, `goto` through load, then `evaluate` for the same values. The three standalone servers use `chromium.connectOverCDP`. This measures client-visible performance, including transport and browser lifecycle costs. No screenshot is requested during navigation. Browser rendering, networking and script capabilities differ. **Vein does not support JS + XHR + fetch or dynamic scripts.** Vendor figures and unrelated crawl workloads are excluded.
- Cold time starts before forking and ends at receipt of the first successful check, including imports, service startup and initial load. It excludes server setup and version queries. First load alone starts after driver setup. Warm throughput divides checked pages by wall time. Percentiles use nearest rank within each run. The elapsed time includes assertions. No concurrency or normal CLI crawl pacing is simulated. Regular crawler origin, URL, redirect, depth, page and delay safeguards are unchanged.
- On Linux the harness sums process RSS for the worker and descendants via `/proc` parent links every 150 ms and at IPC milestones. It excludes the server and supervisor. This can count shared pages multiple times and miss transient peaks. RSS includes Playwright for browser runs. `crawlPeakMiB` ends before core tests. `peakTreeMiB` covers the entire worker. `driverMiB` records only the Node process at the end of an operation group. Other platforms return null tree measurements.

## Vein operations

Median p50 / p95 in ms on `examples/directory.html`, except the isolated paint test. Raw throughput and RSS snapshots appear in the JSON. Each group warms up three times then runs 100 iterations, or 12 for capture and encode. Groups share one worker after the crawl. RSS snapshots include retained allocations and garbage from earlier groups.

| Operation | Starting native | 0.2 native | 0.2 WASM |
|---|---:|---:|---:|
| HTML to queryable DOM | 0.570 / 1.956 | 0.596 / 3.869 | 0.627 / 2.909 |
| Static page and field evidence | 0.874 / 4.039 | 0.717 / 2.574 | 0.820 / 3.090 |
| Render from parsed DOM | 21.399 / 37.239 | 1.057 / 4.309 | 2.123 / 5.948 |
| Observe existing session | 0.367 / 3.074 | 0.019 / 0.040 | 0.020 / 0.087 |
| Extract from existing session | 0.039 / 0.123 | 0.026 / 0.127 | 0.041 / 0.217 |
| Forced paint, one rounded gradient at 1280 × 800 | 0.172 / 1.308 | 0.095 / 0.190 | 0.555 / 2.368 |
| Fresh session through PNG | 31.265 / 69.164 | 12.430 / 42.841 | 28.286 / 70.895 |
| Re-encode existing canvas | 6.103 / 11.003 | 4.235 / 11.104 | 5.546 / 7.036 |

Render includes eager raster on the starting revision and deferred raster in 0.2. Use fresh session through PNG for the same pixel-producing endpoint. Whole-worker peak RSS medians including these groups were 771.0, 304.7 and 300.7 MiB respectively.

## Reproduce optional comparisons

Use Linux, a full `npm ci --ignore-scripts`, the native toolchain and trusted test binaries on PATH. Browser comparisons are test-only. Install Chromium and Firefox with `node_modules/.bin/playwright install chromium firefox`. Omit unavailable engines from the list. To reproduce the baseline, use a new directory beside this checkout.

~~~sh
export BLOOD_CPU=generic
npm run build:core
git worktree add --detach ../vein-before c2a4d74
(cd ../vein-before && npm ci --ignore-scripts && npm run build:core)
BENCH_BASE=../vein-before BENCH_REV=c2a4d74 BENCH_RUNS=3 \
  BENCH_ENGINES=base,vein,wasm,obscura,blood-browser \
  BENCH_OUT=build/comparison.json npm run bench
BENCH_RUNS=2 BENCH_ENGINES=obscura,blood-browser,lightpanda,chromium,firefox \
  BENCH_OUT=build/external.json npm run bench
~~~

`BENCH_CORE=0` skips operation groups. `BENCH_PAGES` can shorten smoke tests to 1–997 pages. `BENCH_RUNS` accepts 1–20. Check engine versions and backend fields before comparing. Only the local fixture runner enables Obscura private-network access. Keep the CDP services on loopback.

Linux x64 artifacts verified for these trials were the [Obscura v0.3.0](https://github.com/h4ckf0r0day/obscura/releases/tag/v0.3.0) standard archive (SHA-256 `ec768f4ebe0148c32985e62114397a86974691e9f0364d14b24057aab4df1bdd`), `@context-dot-dev/blood-browser-linux-x64@0.1.14` (npm integrity `sha512-rS0oMTb+4RdVZUZr4UhapvFrdc31ffqAjYz+j1ZebOe2DgC6AUO3aF8w3e7w2kQdGAOYiMeTur2RtcI4W1B5YQ==`), and [Lightpanda nightly](https://github.com/lightpanda-io/browser/releases/tag/nightly) `lightpanda-x86_64-linux` (SHA-256 `9ddb60bed556cb96c821a8c02517165db75ba127e327a3630a6fc9c95e9218ad`). Nightly assets can change. No vendor binaries are included.
