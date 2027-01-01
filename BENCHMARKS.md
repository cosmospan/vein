# Static HTML benchmarks · 0.2 development

Run `npm run bench` in a checkout with production dependencies. It prints trial tables and writes `build/bench.json`. The default runs three independent Vein processes. Use `VEIN_BACKEND=wasm` for the bundled module or `VEIN_BACKEND=native` after `npm run build:core`. An unavailable explicit choice fails.

## Warm HTTP service

On 32 small static pages, Vein returned more PNGs and Markdown documents per second than Blood Browser. **Blood Browser used less memory.** These are measurements of the [batch service](docs/guide.md#batch-requests) on a shared Linux machine. The upstream benchmark uses a different set of pages, including JavaScript applications.

| Output | Concurrent requests | Engine | Requests/s | p50 / p95, ms | Peak tree RSS, MiB |
| --- | ---: | --- | ---: | ---: | ---: |
| PNG | 1 | Vein | 98.8 | 9.36 / 17.47 | 136.5 |
| PNG | 1 | Blood Browser | 66.1 | 14.29 / 21.52 | 110.7 |
| PNG | 16 | Vein | 188.7 | 73.85 / 92.25 | 137.9 |
| PNG | 16 | Blood Browser | 134.5 | 101.24 / 140.99 | 111.2 |
| Markdown | 1 | Vein | 248.1 | 3.60 / 6.67 | 138.3 |
| Markdown | 1 | Blood Browser | 162.6 | 5.04 / 11.09 | 110.3 |
| Markdown | 16 | Vein | 852.9 | 16.35 / 25.28 | 138.3 |
| Markdown | 16 | Blood Browser | 392.1 | 35.63 / 48.03 | 110.1 |

[All 20 paired rounds at `5943b3e`](evidence/service-5943b3e.json) used native Blood, Node 26.8.1 and Blood Browser 0.1.14 on Linux x64, AMD EPYC 9V74 with a four-CPU quota. Each service completed 2,560 measured requests without a failure. At 16 concurrent requests Vein led in 16 of 20 PNG rounds and 17 of 20 Markdown rounds. Page scripts, XHR and dynamic script loads are unsupported in Vein and excluded from the workload.

### How to reproduce

Build the native core and put a verified `blood-browser` executable on PATH for the optional comparison. Omit `BENCH_BLOOD` for Vein alone. Use `VEIN_BACKEND=wasm` to measure the bundled backend.

~~~sh
VEIN_BACKEND=native BENCH_BLOOD=1 npm run bench:service
~~~

The [driver](tests/service-bench.mjs) writes `build/service-bench.json`. Each service stays running after one warmup per case. Each round rotates the 32 page IDs and alternates which service runs first. Both receive authenticated loopback HTTP requests. Vein resolves registered IDs, while Blood Browser accepts the corresponding URLs. Vein allows four active jobs on one Node process with asynchronous PNG encoding. Blood Browser starts with four workers. Both fetch each document once per request. The harness checks fresh reads, HTTP status, media type, normalized Markdown, 800 × 600 PNG dimensions, a page-specific color marker and text coverage. After the first decode, each PNG must match that engine's per-page SHA-256. These checks establish consistency and basic content, not exact visual equivalence.

Timings include the client request through the full response body. Decoding and hash checks follow each wave. Cells are medians of per-round results, including nearest-rank latency percentiles. RSS sums the service process and descendants at wave boundaries and every 25 ms. It excludes the common client and origin, can double-count shared memory and can miss brief peaks. Markdown measurements include memory retained after screenshots.

### Memory and variability

The [initial service](evidence/service-f59367b.json) created a new canvas for each screenshot. Reusing up to four private surfaces and skipping session metadata reduced the **highest sampled RSS across all waves** from 166.5 to 138.8 MiB. The median peak during concurrent PNG waves changed from 139.0 to 137.9 MiB. Every per-page PNG hash stayed the same. Separate runs on a shared host do not isolate the contribution of each change.

The [small-heap run](evidence/compact-a1adf6f.json) used `BENCH_COMPACT=1` to pass `--optimize-for-size --max-semi-space-size=1` to the Vein service. At 16 concurrent PNG requests, median peak RSS was 113.9 MiB for Vein and 113.4 MiB for Blood Browser. Throughput was 144.9 and 107.9 PNGs/s respectively. At concurrency one, Vein's PNG p95 was slower at 28.58 versus 27.12 ms. The default CLI leaves Node's heap settings unchanged.

## Cold CLI startup

The full CLI now looks up system fonts on demand. Relative heading sizes, paired fractional margins and baseline placement also changed. In [20 rotating trials](evidence/cold-system-3d54475.json), median time to a complete PNG fell **29%** and median sampled peak RSS fell **21%**. Blood Browser still started much faster and used less memory.

| CLI | Median / p95 time to PNG, ms | Peak PSS / RSS, MiB | Different pixels vs Chromium |
| --- | ---: | ---: | ---: |
| Vein native `fd7492b` | 1,796.60 / 2,338.61 | 68.89 / 97.87 | 2,176 |
| Vein native `3d54475` | 1,269.74 / 1,677.09 | 58.63 / 77.47 | 1,301 |
| Blood Browser 0.1.14 | 35.69 / 66.37 | 20.17 / 20.89 | 1,553 |

These fresh processes ran the same [Local news check](#cold-reader-screenshots) at 800 × 600. The harness also ran the reduced-feature system-curl reader. PSS and RSS are medians of sampled peaks for the CLI PID through PNG completion. P95 uses nearest rank. The foreground union with Chromium 161.0.8219.4 contained just 2,682 pixels for the new Vein CLI. Most of the frame is blank. Small differences in font rasterization count as mismatches. This single image cannot establish broader rendering fidelity. Compare builds within one run because host load varies.

To repeat, build the reader and the native core in the current checkout, then build the baseline in a separate worktree.

~~~sh
git worktree add --detach ../vein-before fd7492b
(cd ../vein-before && npm ci --ignore-scripts && npm run build:core)
BENCH_FULL=1 BENCH_BASE=../vein-before BENCH_REV=fd7492b BENCH_BLOOD=1 VEIN_BACKEND=native npm run bench:reader
~~~

## Distribution size

The [production-only npm installs](evidence/size-a1adf6f.json) used Linux x64, Node 26.8.1 and npm 11.19.1. Vein's private WASM package and dependencies totaled 18.68 MiB compressed and 56.63 MiB installed. Blood Browser 0.1.14 and its Linux package totaled 13.59 and 27.31 MiB. Size is informational for this development cycle.

Run `BENCH_BLOOD=1 npm run bench:size` to generate `build/size-bench.json`. This stages a private package while the release hold is active. It installs each client separately with lifecycle scripts disabled and checks the CLI version and Vein WASM doctor. The compressed measurement sums unique installed package tarballs verified against npm integrity records. Installed bytes count regular files under node_modules, excluding the hidden lockfile. Both omit Node itself, OS libraries, font files, metadata traffic and filesystem overhead.

## Cold screenshots with the full renderer

The next two experiments predate the CLI font and spacing changes above.

**Blood Browser started faster than Vein's full Node CLI** and used less memory. Our optional reduced reader was the fastest client on this unstyled input. The reader cannot substitute for a styled screenshot. The [four-client comparison](evidence/reader-comparison.json) repeats the Local news test below, adding `node cli.mjs screenshot` with native Blood. Each client produced 20 checked PNGs after its smoke check. Times vary between runs on the shared host.

| Linux CLI | Median time to PNG | Median sampled peak PSS | Median sampled peak RSS | Exact pixels vs Chromium |
| --- | ---: | ---: | ---: | ---: |
| Vein Node CLI, native | 788.78 ms | 61.65 MiB | 90.07 MiB | 99.55% |
| Vein reader, system curl | 25.81 ms | 9.20 MiB | 10.44 MiB | 99.47% |
| Vein reader, reduced curl | 20.76 ms | 6.99 MiB | 8.20 MiB | 99.47% |
| Blood Browser 0.1.14 | 23.08 ms | 20.01 MiB | 20.73 MiB | 99.68% |

After [building the reader clients](#repeat-the-reader-comparison), run the following from the checkout. The four-client run writes `build/reader-comparison.json`.

~~~sh
VEIN_BACKEND=native BENCH_FULL=1 BENCH_READER_ALT=build/vein-reader-lite BENCH_BLOOD=1 npm run bench:reader
~~~

### Restrict fonts for a dedicated capture process

The test host has 583 font entries. For a known corpus you can preload a trusted directory with a smaller set. The [font comparison](evidence/fonts-comparison.json) used 12 Liberation faces. At 20 launches per configuration, median time to PNG went from 920.78 to 624.76 ms. Sampled peak RSS went from 90.97 to 71.16 MiB. Every PNG matched byte for byte. Different fonts, scripts and missing glyphs can change text metrics and output. The current CLI looks up system fonts on demand. Explicit font preloads can change the result.

~~~sh
export VEIN_FONT_DIR=/usr/share/fonts/truetype/liberation
node --import ./tools/fonts.mjs cli.mjs screenshot examples/directory.html --out subset.png
VEIN_BACKEND=native BENCH_FONTS=1 npm run bench:reader
~~~

The font comparison explicitly preloads both catalogs, writes `build/fonts-comparison.json` and fails if the full and restricted runs differ in PNG bytes. Both full-renderer comparisons used application revision `1fceab0` with the benchmark extensions in this checkout.

## Cold reader screenshots

On the [Local news fixture](https://github.com/context-dot-dev/blood-browser/blob/main/bench/main.mjs), a smaller HTTP build cut Vein reader startup by **28%**. It produced the first PNG 25% sooner than Blood Browser 0.1.14 with 67% lower sampled peak PSS. The standard reader took 4% longer than Blood Browser. Both Vein builds produced byte-identical PNGs.

| Linux CLI | Median time to PNG | Median sampled peak PSS | Median sampled peak RSS | Exact pixels vs Chromium |
| --- | ---: | ---: | ---: | ---: |
| Vein reader, system curl | 32.58 ms | 9.20 MiB | 10.43 MiB | 99.47% |
| Vein reader, reduced curl | 23.57 ms | 6.75 MiB | 7.96 MiB | 99.47% |
| Blood Browser 0.1.14 | 31.33 ms | 20.27 MiB | 20.98 MiB | 99.68% |

[All 60 samples and checks](evidence/reader-bench.json) were collected at `37eff9b` on a shared Linux x64 AMD EPYC 9V74 host with a four-CPU quota, 16 GiB memory limit and Node 26.8.1. Each client ran a smoke check followed by 20 fresh processes in rotating order. The timer starts just before spawning the CLI and ends when the harness reads a complete PNG. It includes file detection and local HTTP. Filesystem caches can be warm. Linux `smaps_rollup` samples cover the CLI PID every 5 ms until PNG detection. Some launches yielded only one sample. Short peaks and child processes can be missed. PSS apportions shared pages. These numbers cannot be compared directly with a cgroup peak or a different machine.

The input is a title, heading and paragraph at 800 × 600 and scale 1. The harness checks extracted text, dimensions, nonwhite coverage and deterministic PNG hashes. Most of the page is blank. Chromium 161.0.8219.4 produced 2,527 dark pixels, Blood Browser 2,527 and Vein 2,544. The optional reading view flattens markup and omits author CSS. This experiment measures neither full Vein CLI startup nor general visual fidelity, JavaScript execution or the upstream crawl.

### Repeat the reader comparison

On Linux install the [reader dependencies](docs/guide.md#linux-reading-view), development dependencies and Playwright Chromium. For the smaller build supply an unpacked, patched curl source tree with a configure script. The measured build used Debian curl 8.14.1-2+deb13u7 with OpenSSL and zlib. The smaller build uses HTTP/1.1. Rebuild it when curl receives security updates.

~~~sh
npm run build:reader
npm run test:reader
sh tools/build-reader-http.sh /path/to/curl
BENCH_READER_ALT=build/vein-reader-lite BENCH_BLOOD=1 npm run bench:reader
~~~

The optional comparison expects a verified `blood-browser` executable on PATH. Omit either environment variable to skip that client. The harness writes `build/reader-bench.json`.

## Checked navigation at `587ad3f`

[Three runs per client](evidence/navigation-587ad3f.json) followed 997 consecutive loopback links after a separate first navigation. Each navigation checked the label, next href and all four rectangle coordinates. The fixture contains a fixed-size link. No PNG, script execution or external resource loads are involved. All 12 runs passed.

| Client | Cold first page | Warm pages/s | Warm p50 / p95 | Crawl peak tree RSS |
| --- | ---: | ---: | ---: | ---: |
| Vein native | 328 ms | 942.7 | 0.59 / 3.31 ms | 106.5 MiB |
| Vein WASM | 413 ms | 1,038.0 | 0.59 / 2.94 ms | 100.4 MiB |
| Blood Browser 0.1.14 | 1,094 ms | 84.6 | 9.87 / 24.30 ms | 218.7 MiB |
| Obscura 0.3.0 | 804 ms | 41.9 | 21.49 / 39.94 ms | 208.4 MiB |

These are medians on a shared Linux x64 AMD EPYC 9V74 host with a four-CPU quota and Node 26.8.1. Cold time includes worker startup and the first verified response. Vein runs in-process. The other clients include Playwright and CDP in both timings and RSS. Those costs limit what the results say about engine speed. The test uses a separate loopback driver and leaves production crawl pacing unchanged. The upstream 933-page crawl and scripting benchmarks remain unscored.

~~~sh
BENCH_CORE=0 BENCH_CLI=0 BENCH_ENGINES=vein,wasm,blood-browser,obscura npm run bench
~~~

## Checked navigation at `dee2463`

[Three runs per engine](evidence/navigation-dee2463.json) on the same cloud machine followed 997 consecutive loopback links per run after a separate first navigation. Each page had to return the expected text, relative destination and rectangle. The table shows medians of the trial results.

| Client | Cold first page | Warm pages/s | Warm p50 / p95 | Crawl process-tree peak RSS |
| --- | ---: | ---: | ---: | ---: |
| Vein native | 253 ms | 696 | 0.78 / 3.72 ms | 92.8 MiB |
| Vein WASM | 281 ms | 850 | 0.62 / 3.94 ms | 97.4 MiB |
| Blood Browser 0.1.14 | 893 ms | 83.9 | 10.02 / 23.90 ms | 221.7 MiB |

Reproduce with `BENCH_CORE=0 BENCH_CLI=0 BENCH_ENGINES=vein,wasm,blood-browser npm run bench`. Vein runs in-process. Blood Browser runs through a Playwright CDP connection. The measured difference includes the automation protocol and driver, and RSS counts shared pages in each process. The [upstream benchmarks](https://github.com/context-dot-dev/blood-browser/blob/main/docs/BENCHMARKS.md) use different workloads. Vein keeps page scripts inert, so script execution, XHR and dynamic loading remain unscored.

## Cold navigation and viewport checks at `db53512`

Median time from process launch to the first verified page fell **32% on native and 18% on WASM** compared with `72142b3`. The HTTP client now loads only the selected transport and waits for a compressed response before loading decoders. Standalone viewport checks validate dimensions without loading the full job schema. Jobs and MCP still use their schemas. The Blood binaries are identical across the two revisions.

| Backend | Cold navigation, ms | Cold peak, MiB | Three-width CLI, ms | CLI peak, MiB |
| --- | ---: | ---: | ---: | ---: |
| [Native trials](evidence/cold-native.json) | 327.69 → 224.37 | 60.78 → 57.57 | 918.24 → 739.61 | 97.92 → 88.94 |
| [WASM trials](evidence/cold-wasm.json) | 328.10 → 267.57 | 62.97 → 54.57 | 812.59 → 747.72 | 97.36 → 87.90 |

Each cell compares medians across six alternating pairs of fresh processes. Cold navigation improved in five native pairs and four WASM pairs. The three-width CLI finished sooner in four pairs per backend. Both peak memory measurements decreased in every pair.

| Backend | Warm pages/s | Warm p50 / p95, ms | Crawl peak, MiB | Separate CLI extraction, ms |
| --- | ---: | ---: | ---: | ---: |
| Native | 909 → 862 | 0.69 / 3.09 → 0.66 / 3.61 | 103.06 → 94.42 | 173 → 196 |
| WASM | 881 → 977 | 0.63 / 3.48 → 0.61 / 3.08 | 102.02 → 95.45 | 205 → 222 |

Warm native throughput fell in four of six pairs. The separate source-only extraction command also took longer on both backends. This path already skipped job schema loading. Host load varied considerably. For example, the updated native cold time ranged from 169 to 527 ms. These measurements cover one uncompressed HTTP fixture and a local file. They do not predict TLS, remote server or compressed response latency.

The worker verifies a fixed-size link's text, next href and geometry on the first request and each of 997 subsequent requests. Cold timing ends when the parent receives the first successful check. Warm percentiles are medians of worker percentiles. After each crawl, separate CLI processes extract fields and then inspect the [directory](examples/directory.html) at 390, 900 and 1280 px. CLI timings include process exit. The parent checks the viewport sizes, button actionability and right edge, archive link width and distinct snapshots. Linux process-tree RSS samples run every 150 ms and at milestones for navigation and every 50 ms for CLI commands. Sampling can miss short peaks.

### Reproduce the startup comparison

Shared Linux x64 AMD EPYC 9V74, four-CPU quota, 16 GiB memory limit, Node 26.8.1, Blood 0.0.27. The measured baseline used an archive with shared dependencies and the unchanged native library. To rebuild both revisions independently, start at `db53512` with the [Linux toolchain](docs/guide.md#build-and-test).

~~~sh
export BLOOD_CPU=generic
npm ci --ignore-scripts
npm run build:core
git worktree add --detach ../vein-72142b3 72142b3
(cd ../vein-72142b3 && npm ci --ignore-scripts && npm run build:core)
export BENCH_BASE=../vein-72142b3 BENCH_REV=72142b3 BENCH_RUNS=6
export BENCH_CORE=0 BENCH_VIEWPORTS=1
BENCH_ENGINES=base,vein VEIN_BACKEND=native BENCH_BASE_BACKEND=native \
  BENCH_OUT=build/cold-native.json npm run bench
BENCH_ENGINES=base,wasm VEIN_BACKEND=wasm BENCH_BASE_BACKEND=wasm \
  BENCH_OUT=build/cold-wasm.json npm run bench
~~~

## High-resolution PNG exports at `493944c`

With 12 different 2560 × 1440 pages open, **sampled peak process-tree RSS fell by 63% on both backends**. First exports were faster in all eight pairs. The previous build kept a native canvas for each of these frames. The new build shares one staging image during a synchronous batch, releases the private canvas after encoding and keeps a compressed copy when the file fits in 256 KiB.

| Backend | First export p50 / p95, ms | Repeat p50, ms | Revisit p50, ms | Added RSS, MiB | Peak tree RSS, MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Native](evidence/exports-native.json) | 64.06 / 107.17 → 37.32 / 49.67 | 14.112 → 0.016 | 13.498 → 0.017 | 368.34 → 20.28 | 534.98 → 198.53 |
| [WASM](evidence/exports-wasm.json) | 93.58 / 133.00 → 44.77 / 67.03 | 16.340 → 0.016 | 14.623 → 0.017 | 368.21 → 20.72 | 549.17 → 204.58 |

Each column compares the median of four runs at `3d48249` with four at `493944c`. Order reversed every round. After a checked 997-page loopback crawl and one warm-up export, each worker opened 12 copies of the directory with different headings. **First export** times only `frame.png()` on each fresh frame. **Repeat** reads the last frame 12 times. **Revisit** reads each frame again in order. Each timed group has 12 samples per worker, so its p95 is the slowest sample. The worker checked dimensions and SHA-256 digests outside the timed intervals. All corresponding images matched across revisions and backends.

Every file fit the compressed cache. Repeat and revisit measure copying the saved bytes into a caller-owned buffer. Large frames whose PNG exceeds 256 KiB require another raster pass on each request. Reading `frame.canvas` keeps the writable canvas alive and disables caching. The standard benchmark separates repeated PNG reads (`repeatPNG`) from re-encoding an exposed canvas (`encode`).

Added RSS is the worker's change from after warm-up to after the first 12 exports with two explicit collections at each endpoint. The synchronous batch still holds the staging image at the second sample. Peak tree RSS covers the whole worker including navigation, with sampling every 150 ms and at milestones. Short peaks can be missed. Native cold navigation rose from 355 to 405 ms and WASM from 335 to 377 ms. Warm throughput moved from 1,035 to 1,051 pages/s native and 660 to 915 pages/s WASM. Navigation precedes the first capture and never calls the changed export path. Shared host load varied between trials.

### Repeat the PNG comparison

Linux x64, AMD EPYC 9V74, four-CPU quota, 16 GiB limit, Node 26.8.1, Blood 0.0.27. The two builds share identical Blood sources and dependencies. The recorded trials used a baseline archive with the same installed modules and native library. From the measured revision with dependencies installed, use a separate checkout to build the baseline independently.

~~~sh
export BLOOD_CPU=generic
npm run build:core
git worktree add --detach ../vein-3d48249 3d48249
(cd ../vein-3d48249 && npm ci --ignore-scripts && npm run build:core)
export BENCH_BASE=../vein-3d48249 BENCH_REV=3d48249 BENCH_RUNS=4
export BENCH_CLI=0 BENCH_CORE=0 BENCH_PNG=1
BENCH_ENGINES=base,vein VEIN_BACKEND=native BENCH_BASE_BACKEND=native \
  BENCH_OUT=build/exports-native.json npm run bench
BENCH_ENGINES=base,wasm VEIN_BACKEND=wasm BENCH_BASE_BACKEND=wasm \
  BENCH_OUT=build/exports-wasm.json npm run bench
~~~

## Fixed-height navigation at `de155a0`

[All twelve trials and operation timings](evidence/navigation-rc.json) · Two sequential rounds with client order reversed. A worker loads one cold page and follows 997 more links, one at a time. Every load must return the expected record text, exact next href and a 160 × 32 px link at (12, 12). Each column shows the mean of the two worker results. The p50 and p95 columns summarize each worker's warm latencies. They are not percentiles of a pooled sample.

| Client | Cold ms | Warm pages/s | p50 ms | p95 ms | Crawl peak RSS, MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Vein native | 279.6 | 1,097.1 | 0.57 | 2.76 | 106.5 |
| Vein WASM | 360.2 | 969.2 | 0.65 | 3.14 | 106.0 |
| Obscura 0.3.0 | 872.9 | 43.7 | 20.34 | 39.31 | 207.2 |
| Blood Browser 0.1.14 | 838.3 | 89.5 | 9.79 | 20.38 | 218.4 |
| Lightpanda nightly 13976 | 924.7 | 46.3 | 18.69 | 39.98 | 192.1 |
| Chromium 161.0.8219.4 | 1,329.6 | 23.2 | 38.30 | 81.67 | 688.9 |

Vein had the highest throughput and lowest sampled crawl RSS in this test. Native ran at 1,092 and 1,102 pages/s. WASM varied from 818 to 1,121 pages/s. The sample is small. Vein runs in-process, reuses the stylesheet plan and can lay out these fixed boxes without font measurement or rasterization. Playwright measures navigation and evaluation over a browser connection for the other engines. The comparison includes those costs and the Playwright driver. It cannot isolate engine speed. JavaScript execution, XHR, fetch and dynamic script injection are unsupported in Vein. The production crawler retains its normal scope checks and request spacing.

Cold time includes process creation through the first successful assertion. The parent samples the worker process tree every 150 ms and at milestones, ending the crawl measurement before core operations. This can miss short peaks and double-count shared pages. The fixture server is outside the worker tree. The separate CLI measurement starts another process and verifies a local extraction through exit. See the [harness](tests/bench.mjs) and [worker](tests/bench-worker.mjs).

### Startup and allocation changes

Each row compares six alternating pairs against `066c77a` with the same fixed-height fixture. All values are medians. `e553c10` loads a single-file CSS distribution in Node, delays renderer loading for source-only API calls and lets static jobs use the shared field validator. `de155a0` also includes intrinsic widths, final-height alignment and reuse of immutable layout records and small input buffers. Its tests use the new Blood library on both backends. Each baseline uses the old library.

| Checkpoint | CLI extract ms | CLI peak MiB | Cold navigation ms | Warm pages/s | Crawl peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| [First native](evidence/startup-first-native.json) | 289.3 → 227.5 | 59.8 → 49.1 | 353.4 → 251.2 | 1,150 → 985 | 106.9 → 107.0 |
| [First WASM](evidence/startup-first-wasm.json) | 343.5 → 172.7 | 57.4 → 44.1 | 339.6 → 284.6 | 1,067 → 907 | 100.3 → 105.0 |
| [Updated native](evidence/startup-native.json) | 349.5 → 203.0 | 59.5 → 48.5 | 292.4 → 335.2 | 858 → 735 | 104.7 → 104.1 |
| [Updated WASM](evidence/startup-wasm.json) | 308.7 → 210.3 | 57.5 → 47.4 | 347.6 → 271.2 | 905 → 1,184 | 102.8 → 104.5 |

The updated CLI finished faster and used less peak memory in every pair across both backends. Native navigation regressed in four of six pairs for both cold latency and throughput. WASM improved in four of six pairs for both measures, with higher median crawl memory. Run-to-run variation is large, including among baseline processes. The six-client comparison and these revision pairs are independent experiments. Do not combine their samples.

### Repeat the measurements

Shared Linux x64 AMD EPYC 9V74, four-CPU quota, 16 GiB memory limit, Node 26.8.1, Blood 0.0.27 with generic CPU, Playwright 1.66.1. At `de155a0`, follow the [Linux setup](docs/guide.md#build-and-test) and install the verified external binaries on PATH for the final command. The recorded baseline used an archive of `066c77a`, its own build and a shared lockfile install. Use `e553c10` for the first pair of experiments.

~~~sh
export BLOOD_CPU=generic
npm ci --ignore-scripts
npm run build:core
git worktree add --detach ../vein-066c77a 066c77a
(cd ../vein-066c77a && npm ci --ignore-scripts && npm run build:core)
BENCH_BASE=../vein-066c77a BENCH_REV=066c77a BENCH_RUNS=6 BENCH_CORE=0 \
  BENCH_ENGINES=base,vein VEIN_BACKEND=native BENCH_OUT=build/startup-native.json npm run bench
BENCH_BASE=../vein-066c77a BENCH_REV=066c77a BENCH_RUNS=6 BENCH_CORE=0 \
  BENCH_ENGINES=base,wasm VEIN_BACKEND=wasm BENCH_BASE_BACKEND=wasm \
  BENCH_OUT=build/startup-wasm.json npm run bench
BENCH_RUNS=2 BENCH_ENGINES=vein,wasm,obscura,blood-browser,lightpanda,chromium \
  VEIN_BACKEND=native BENCH_OUT=build/navigation-rc.json npm run bench
~~~

## Long pages at `55fc70c`

Holding 24 long pages open used **about 73% less additional JavaScript heap** on both backends than at `055266f`. Peak process-tree RSS fell in all eight pairs. The new renderer keeps the text needed to paint the viewport and releases large buffers of offscreen word coordinates. It retains layout boxes for queries and reflows text when the viewport changes.

| Backend | Added heap, MiB | Added ArrayBuffers, MiB | Change in worker RSS, MiB | Peak tree RSS, MiB |
| --- | ---: | ---: | ---: | ---: |
| [Native](evidence/retained-native.json) | 30.60 → 8.31 | 10.53 → 0.06 | 70.67 → 43.32 | 232.49 → 201.89 |
| [WASM](evidence/retained-wasm.json) | 30.34 → 8.17 | 10.53 → 0.06 | 73.98 → 40.79 | 238.40 → 206.11 |

Each worker finished its 997-page crawl, warmed font loading and PNG encoding with one long page, then held 24 independent sessions open at 640 × 400 px. Each contained a 60,002-word paragraph and an offscreen link whose label and vertical position were checked. The first three columns show the change from before opening the sessions to after observing all 24, with two explicit garbage collections at each endpoint. These measures overlap. **Peak tree RSS** is the sampled high point across the entire trial, including the crawl and subsequent PNG exports. Every PNG hash matched across the two revisions. The worker ran with `--expose-gc` only for this experiment. The test uses unusually long paragraphs to stress lazy capture.

| Backend and link sizing | Cold ms | Warm pages/s | Warm p50 / p95, ms | Crawl peak RSS, MiB |
| --- | ---: | ---: | ---: | ---: |
| Native, fixed | 374.49 → 404.08 | 857.8 → 923.5 | 0.64 / 3.44 → 0.61 / 2.97 | 114.44 → 105.29 |
| WASM, automatic | 701.12 → 925.72 | 963.4 → 1,038.8 | 0.71 / 2.59 → 0.60 / 2.47 | 144.00 → 138.24 |

Median cold time increased on both backends. Throughput improved in three of four pairs per backend. The timed crawl uses a fresh Session for each page, checks the text, next href and geometry, and excludes the first load. It exercises rendering on loopback. The production crawler still enforces scope, budgets and the HTTP delay.

## Reflow at `5c96a7a`

The earlier checkpoint added bounded reuse of immutable styles for simple tag rules, reused constant parts of layout records within a layer, and reduced temporary objects on resize. The reference is again `055266f`. These trials ran separately, without the long-page operation or explicit collection.

| Backend | First resize | Fresh session p50 | Warm p50 | Warm p95 | Three widths p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Native](evidence/reflow-native.json) | 27.80 → 14.66 | 3.24 → 3.67 | 6.76 → 4.98 | 23.39 → 17.54 | 42.69 → 29.75 |
| [WASM](evidence/reflow-wasm.json) | 18.99 → 20.79 | 3.88 → 3.40 | 5.30 → 3.94 | 16.08 → 10.94 | 26.11 → 24.12 |

Times are in milliseconds. The first change from 1280 to 390 px was sampled once per process. The fresh-session test separately timed the same change for 16 new sessions in a warm worker, excluding setup. The warm and three-width operations use the [catalog protocol](#responsive-sessions-at-011b3b6). Every resize checks 120 link rectangles. The native fresh-session median and standalone WASM first resize were slower. Separate CLI extraction medians rose from 332 to 392 ms native and 291 to 310 ms WASM.

The preceding crawl rose from 798 to 912 pages/s native and 765 to 819 pages/s WASM. Each backend won two of four pairs. Crawl peak RSS changed from 105.67 to 105.91 MiB native and 139.01 to 137.64 MiB WASM. PNG capture p50 changed from 14.19 to 12.64 ms native and 12.25 to 13.65 ms WASM.

### Reproduce both comparisons

Both experiments report medians across four alternating pairs per backend. Workers ran sequentially on a shared Linux x64 AMD EPYC 9V74 host with a four-CPU quota, 16 GiB memory limit and Node 26.8.1. The native fixture uses fixed height and WASM uses automatic height. Compare revisions within each row. Host load varies substantially. The JSON contains all individual trials. The recorded baseline shared the unchanged dependencies and native library with the tested checkout.

Use the [Linux build instructions](docs/guide.md#build-and-test) at `55fc70c`. For the reflow experiment use `5c96a7a` and omit the export of `BENCH_RETAIN` and `BENCH_CORE` in a fresh shell.

~~~sh
export BLOOD_CPU=generic
npm ci --ignore-scripts
npm run build:core
git worktree add --detach ../vein-055266f 055266f
(cd ../vein-055266f && npm ci --ignore-scripts && npm run build:core)
export BENCH_BASE=../vein-055266f BENCH_REV=055266f BENCH_RUNS=4
export BENCH_RETAIN=1 BENCH_CORE=0
BENCH_ENGINES=base,vein VEIN_BACKEND=native BENCH_OUT=build/paired-native.json npm run bench
BENCH_ENGINES=base,wasm BENCH_FIXTURE=flow BENCH_BASE_BACKEND=wasm \
  BENCH_OUT=build/paired-wasm.json npm run bench
~~~

## Responsive sessions at `011b3b6`

The [catalog fixture](tests/bench-catalog.mjs) has 120 cards, three responsive column counts and a link per card. The check measures the time a caller waits for geometry and observation, without encoding a PNG. Each control rectangle must match a fresh session at the same width. Separate [regression tests](tests/resize.test.mjs) compare pixels, change text and fonts, check open popovers, and verify that invalid resizes leave the last frame and references usable.

Across four pairs per backend, inspecting three widths improved in every pair. The median time fell **54% on native** and **41% on WASM**. The standalone first resize took longer on both backends. It was slower in six of the eight pairs.

| Build | Three widths | First resize | Warm p50 | Warm p95 |
|---|---:|---:|---:|---:|
| Native e6c0458 | 59.13 | 19.85 | 17.74 | 35.10 |
| Native 011b3b6 | 26.99 | 25.99 | 4.50 | 13.08 |
| WASM e6c0458 | 60.25 | 20.01 | 17.75 | 34.27 |
| WASM 011b3b6 | 35.83 | 24.26 | 6.18 | 23.19 |

[Native raw results](evidence/resize-native.json) · [WASM raw results](evidence/resize-wasm.json)

Each cell reports a median across four worker processes. Times are in milliseconds. **Three widths** is the median p50 across 12 complete inspections per worker. Each inspection parses a fresh document at 390 px, observes it, then resizes and observes at 800 and 1280 px. The standalone **first resize** samples a different operation once per worker, from 1280 to 390 px after the initial document and reference boxes exist. The next two changes complete a warm-up cycle. **Warm p50 and p95** cover 24 more width changes in that session. Height stays at 800 px. Baseline code sets `W` and calls `refresh()` and `observe()`. The updated code calls `resize()`. Both paths include assertions.

The new renderer keeps one generation of measured text keyed by live DOM nodes. Only unchanged labels with matching typography can reuse advances. The cache admits at most 65,536 UTF-16 code units total, with at most 512 per leaf. Blood recomputes line wrapping and placement on each pass. Computed styles may be shared within a render under the same inherited style and matching rules. Cache hits still count toward CSS application and variable expansion limits.

### Startup, navigation and memory

| Build | Cold ms | Pages/s | Crawl RSS | Worker RSS | CLI ms | PNG p50 ms |
|---|---:|---:|---:|---:|---:|---:|
| Native e6c0458 | 451.70 | 991.95 | 116.24 | 263.08 | 322.96 | 15.04 |
| Native 011b3b6 | 397.15 | 938.52 | 109.24 | 251.13 | 347.54 | 12.91 |
| WASM e6c0458 | 861.59 | 787.27 | 147.50 | 262.25 | 294.81 | 11.50 |
| WASM 011b3b6 | 848.25 | 676.05 | 139.12 | 248.49 | 268.07 | 15.32 |

Median peak worker memory fell by 12 MiB on native and 14 MiB on WASM. Cold time improved, but warm navigation throughput was down 5% and 14% respectively. Native CLI extraction and WASM capture also took longer. The range of individual runs was wide. For example, native navigation spanned 840–1,342 pages/s on the updated build. This test does not establish a general navigation speedup.

The native pair used fixed-height links and the WASM pair used automatic height. Compare each pair independently. Each worker ran the usual 997-page checks and directory operations before the catalog. Cold includes process launch through the first successful check. Crawl RSS ends at navigation. Worker RSS covers the complete process tree including raster, encoding and the catalog. Both are sampled peaks in MiB. These measurements include the host runtime and allocator. They cannot isolate the cache's footprint. The CLI extraction runs in its own process. The machine and sampling method match the [previous protocol](#checked-loopback-navigation).

### Reproduce the responsive comparison

Use the [Linux build environment](docs/guide.md#build-and-test) at `011b3b6` and a separate baseline worktree. The recorded trials reused the same dependency install and native library because the lockfile and Blood sources were unchanged. Trials ran sequentially, reversing order every round. The two backend groups ran separately.

~~~sh
export BLOOD_CPU=generic
npm ci --ignore-scripts
npm run build:core
git worktree add --detach ../vein-e6c0458 e6c0458
(cd ../vein-e6c0458 && npm ci --ignore-scripts && npm run build:core)
export BENCH_BASE=../vein-e6c0458 BENCH_REV=e6c0458 BENCH_RUNS=4
BENCH_ENGINES=base,vein VEIN_BACKEND=native BENCH_OUT=build/resize-native.json npm run bench
BENCH_ENGINES=base,wasm BENCH_FIXTURE=flow BENCH_BASE_BACKEND=wasm \
  BENCH_OUT=build/resize-wasm.json npm run bench
~~~

Earlier iterations measured first and warm resizes before the complete three-width operation was added. At `c1744ac`, warm crawl throughput declined in both comparisons ([native](evidence/resize-initial-native.json), [WASM](evidence/resize-initial-wasm.json)). At `3295104`, fewer temporary allocations and a fast path for canonical ASCII text improved some measures, but the first resize was still slower ([native](evidence/resize-second-native.json), [WASM](evidence/resize-second-wasm.json)). The final implementation retains measurements from initial layout too. These small runs have substantial scheduling variance. No results from different rounds or revisions are pooled.

## Navigation and capture at `23e64b1`

The [engine change](https://github.com/cosmospan/vein/compare/21ded4e...23e64b1) loads a smaller DOM and CSS module set, uses Node's HTTP clients with bounded decoding and delays font loading for short labels with fixed dimensions. PNG exports can reuse one private surface per worker. Reading a frame's canvas gives it exclusive ownership. The changes leave the Blood ABI and bundled binary intact.

### Fixed height

Native Vein rose from **217.0 to 648.6 pages/s** and reduced sampled peak process-tree RSS from **204.1 to 118.6 MiB** on this 997-page workload. All three native runs beat their paired baseline on both measures. Individual native results ranged from 310.5 to 650.3 pages/s. The spread matters when comparing the two Vein backends.

| Engine | Cold ms | First load ms | p50 ms | p95 ms | Pages/s | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| Vein native 21ded4e | 1467.8 | 103.6 | 3.19 | 10.11 | 217.0 | 204.1 |
| Vein native 23e64b1 | 543.6 | 150.7 | 0.94 | 5.59 | 648.6 | 118.6 |
| Vein WASM 23e64b1 | 445.9 | 100.8 | 0.96 | 3.75 | 669.0 | 117.2 |
| Obscura 0.3.0 | 1115.9 | 58.5 | 24.48 | 56.27 | 33.9 | 206.8 |
| Blood Browser 0.1.14 | 1049.7 | 29.6 | 11.52 | 31.61 | 68.6 | 223.1 |
| Lightpanda nightly 13976 | 732.0 | 28.6 | 19.57 | 45.71 | 43.6 | 194.5 |

[Fixed-height trials and operations](evidence/performance.json) · Three rounds per engine. Each page specifies `width:160px;height:32px` on a block link. The label fits inside a box whose dimensions are already known. Vein can verify this geometry without loading Canvas.

### Automatic height

The [second workload](evidence/flow.json) replaces `height:32px` with `line-height:32px`. The expected rectangle stays identical, and Vein has to measure text during navigation. Native throughput rose from **172.4 to 620.3 pages/s** and sampled peak RSS fell from **202.8 to 147.0 MiB**. Native results ranged from 356.1 to 1,259.2 pages/s. Each pair improved on both measures. Both external engines completed the cold check sooner than the updated native client. The first navigation now pays for initializing Canvas when it needs text.

| Engine | Cold ms | First load ms | p50 ms | p95 ms | Pages/s | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| Vein native 21ded4e | 1660.5 | 73.1 | 3.97 | 16.04 | 172.4 | 202.8 |
| Vein native 23e64b1 | 1294.3 | 555.2 | 0.86 | 4.59 | 620.3 | 147.0 |
| Vein WASM 23e64b1 | 1772.7 | 965.0 | 0.96 | 5.08 | 541.0 | 146.9 |
| Obscura 0.3.0 | 1287.4 | 132.6 | 25.91 | 64.40 | 32.1 | 206.4 |
| Blood Browser 0.1.14 | 933.5 | 50.2 | 12.22 | 33.42 | 65.4 | 222.5 |

The check ran three rounds per participating client. Lightpanda nightly 13976 reported a height of 20 px on page 0 in the automatic-height pilot. It failed the required 32 px geometry check. To reproduce the failure, run `BENCH_ENGINES=lightpanda BENCH_FIXTURE=flow BENCH_PAGES=5 BENCH_RUNS=1 npm run bench`. Its fixed-height results above passed the same checks.

### Full browsers

[Two separate rounds](evidence/browsers.json) repeated the fixed-height test with Playwright Chromium and Firefox. Native Vein ran in the same sequence, once first and once last. Its two results were 1,136.6 and 606.7 pages/s. The table shows their midpoint. Keep this sample separate from the three-round results above.

| Engine | Cold ms | First load ms | p50 ms | p95 ms | Pages/s | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| Vein native 23e64b1 | 456.2 | 93.4 | 0.77 | 3.11 | 871.6 | 116.4 |
| Chromium 161.0.8219.4 | 921.8 | 82.1 | 38.56 | 80.95 | 22.9 | 688.3 |
| Firefox 162.0.1 | 4147.9 | 589.6 | 90.19 | 183.22 | 10.1 | 1174.2 |

### Interpreting the results

- Every timed navigation must return the correct text, next raw link and exact rectangle, including coordinates. A fresh process checks page 0 before the 997 sequential requests. Times and memory are medians across trials. Cold includes launch through the first check. First load starts after setup. p50 and p95 summarize warm page latency. Peak is sampled tree RSS through navigation, including startup.
- Vein uses its in-process Node API. The other clients include Playwright, the engine process and protocol overhead. The figures compare complete clients. They cannot isolate renderer speed or engine-only memory. In the three-round fixed-height comparison, all three external clients had a faster first load after setup. Neither fixture measures page scripts, XHR, dynamic loading, screenshots or the paced CLI crawler.
- Trials ran sequentially on a shared Linux x64 AMD EPYC 9V74 host, four-CPU quota, 16 GiB memory limit, Node 26.8.1, Playwright 1.66.1 and Blood 0.0.27. Order reverses each round. The [measurement details](#checked-loopback-navigation) describe the driver and RSS sampling limits. The tiny pages reuse styles and a local HTTP connection. Results can change materially with network latency, fonts, documents and host load.

### Local operations

The same three fixed-height workers per Vein build also ran the directory fixture. Each cell gives the median per-run p50 / p95 in milliseconds. The [operation definitions](#vein-operations-at-c4972a1) and iteration counts are unchanged.

| Operation | Native 21ded4e | Native 23e64b1 | WASM 23e64b1 |
|---|---:|---:|---:|
| Parse HTML | 0.494 / 3.223 | 0.498 / 1.958 | 0.564 / 2.080 |
| Static extraction | 0.750 / 3.068 | 0.666 / 1.261 | 0.787 / 2.348 |
| Layout from DOM | 1.546 / 7.923 | 1.891 / 5.248 | 2.678 / 8.221 |
| Observe | 0.019 / 0.048 | 0.025 / 0.138 | 0.053 / 0.152 |
| Extract fields | 0.041 / 0.291 | 0.058 / 0.254 | 0.054 / 0.239 |
| Paint rectangle | 0.097 / 0.270 | 0.131 / 0.552 | 0.431 / 1.598 |
| Session to PNG | 32.428 / 58.150 | 15.249 / 29.864 | 18.563 / 39.104 |
| Encode again | 6.456 / 9.552 | 5.564 / 7.948 | 5.768 / 11.279 |

Fresh native capture improved from 32.43 to 15.25 ms at p50. With all operations included, sampled peak tree RSS fell from 305.9 to 231.0 MiB. Native layout from a parsed DOM rose from 1.55 to 1.89 ms at p50. The separate native CLI extraction took 530.8 ms through exit versus 448.1 ms previously, with peak RSS down from 67.8 to 59.9 MiB. The bundled WASM CLI took 428.5 ms and 57.3 MiB. Three trials cannot establish the cause of small differences.

### Reproduce these trials

Use the [verified test tools](#reproduce-optional-comparisons) on Linux. Run the harness at `23e64b1`. Use another checkout for the baseline. The recorded baseline used an archive of `21ded4e` with the same lockfile install and native library. The Blood sources were identical.

~~~sh
export BLOOD_CPU=generic
npm ci --ignore-scripts
npm run build:core
git worktree add --detach ../vein-21ded4e 21ded4e
(cd ../vein-21ded4e && npm ci --ignore-scripts && npm run build:core)
export BENCH_BASE=../vein-21ded4e BENCH_REV=21ded4e BENCH_RUNS=3
BENCH_ENGINES=base,vein,wasm,obscura,blood-browser,lightpanda \
  BENCH_OUT=build/performance.json npm run bench
BENCH_FIXTURE=flow BENCH_CORE=0 BENCH_CLI=0 \
  BENCH_ENGINES=base,vein,wasm,obscura,blood-browser \
  BENCH_OUT=build/flow.json npm run bench
node_modules/.bin/playwright install chromium firefox
BENCH_RUNS=2 BENCH_CORE=0 BENCH_CLI=0 BENCH_ENGINES=vein,chromium,firefox \
  BENCH_OUT=build/browsers.json npm run bench
~~~

## Initial comparison at `c4972a1`

On this machine the median warm crawl moved from **114.8 to 236.9 pages/s** for native Vein. Sampled peak tree RSS through the crawl dropped from **262.4 to 197.9 MiB**. Both new backends took longer to start than the baseline. The native build had lower capture latency than WASM. Compare the [three-run JSON](evidence/comparison.json) and [additional browser runs](evidence/external.json) before extrapolating.

A [later standalone check](evidence/standalone.json) with the summary table gave 176.7 pages/s and 199.1 MiB for native Vein across three more trials. This check overlapped the tail of site verification. The 236.9 figure is specific to the paired run. Neither number predicts throughput on another machine or a different site.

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

## Vein operations at `c4972a1`

Median p50 / p95 in ms on `examples/directory.html`, except the isolated paint test. Raw throughput and RSS snapshots appear in the JSON. Each group warms up three times then runs 100 iterations, or 12 for capture and encode. Groups share one worker after the crawl. RSS snapshots include retained allocations and garbage from earlier groups.

| Operation | Starting native | 0.2 native | 0.2 WASM |
|---|---:|---:|---:|
| HTML to queryable DOM | 0.570 / 1.956 | 0.596 / 3.869 | 0.627 / 2.909 |
| Static page and field evidence | 0.874 / 4.039 | 0.717 / 2.574 | 0.820 / 3.090 |
| Render from parsed DOM | 21.399 / 37.239 | 1.057 / 4.309 | 2.123 / 5.948 |
| Observe existing session | 0.367 / 3.074 | 0.019 / 0.040 | 0.020 / 0.087 |
| Extract from existing session | 0.039 / 0.123 | 0.026 / 0.127 | 0.041 / 0.217 |
| Forced paint, one solid rounded rectangle at 1280 × 800 | 0.172 / 1.308 | 0.095 / 0.190 | 0.555 / 2.368 |
| Fresh session through PNG | 31.265 / 69.164 | 12.430 / 42.841 | 28.286 / 70.895 |
| Re-encode existing canvas | 6.103 / 11.003 | 4.235 / 11.104 | 5.546 / 7.036 |

Render includes eager raster on the starting revision and deferred raster in 0.2. Use fresh session through PNG for the same pixel-producing endpoint. Whole-worker peak RSS medians including these groups were 771.0, 304.7 and 300.7 MiB respectively.

## Static extraction and layout follow-up

For each Vein trial the current harness also starts a separate CLI process after the navigation worker exits. It runs `node cli.mjs extract examples/directory.html --job examples/fields.json` using the same backend, times launch through exit and checks the heading, four names and completeness. CLI process-tree RSS is sampled every 50 ms. This local file task skips rendering. The network trial still builds a full Session for each page. Set `BENCH_CLI=0` to skip the separate process.

[Four rounds at e562d81](evidence/followup.json) compared the previous development build with a build that avoids loading the renderer for plain CLI extraction, supports more flex and grid layouts and skips uploading old pixels on full-frame WASM paints. Times are medians in ms. Operation columns are medians of per-run p50 values. Memory columns show median sampled process-tree peaks.

| Revision and backend | CLI ms | CLI MiB | Warm pages/s | Crawl MiB | Layout ms | Paint ms | Session to PNG ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| 2424b6d WASM | 1112.8 | 98.9 | 231.4 | 197.4 | 1.768 | 0.449 | 34.96 |
| e562d81 WASM | 463.7 | 63.6 | 210.3 | 198.4 | 1.450 | 0.444 | 27.44 |
| e562d81 native | 479.6 | 66.8 | 214.9 | 199.6 | 1.566 | 0.100 | 25.03 |

The median WASM CLI time fell by 58% and sampled peak RSS by 36%. Warm WASM navigation throughput fell by 9%. Individual runs ranged from 201 to 294 pages/s at `e562d81`. The small difference in isolated paint time is inconclusive. The starting process already used lazy raster and the same CSS cache.

## Navigation after profiling

[Four more rounds at 7b77217](evidence/navigation.json) tested a single DOM resource walk in place of three selector queries, fewer repeated font assignments and direct reads from the response stream. The origin guard, redirect refusal, timeout, byte budget and normal crawler pacing are unchanged. This time the paired WASM baseline was `e562d81`. Each row reports medians. Cold includes process startup and the first check. The final column is the median p50 for a fresh session through PNG.

| Revision and backend | CLI ms | Cold ms | Warm p50 ms | Warm p95 ms | Warm pages/s | Crawl MiB | PNG ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| e562d81 WASM | 437.1 | 1038.5 | 3.69 | 9.91 | 207.1 | 199.6 | 26.90 |
| 7b77217 WASM | 424.3 | 1096.7 | 3.49 | 9.26 | 225.6 | 200.2 | 30.45 |
| 7b77217 native | 599.5 | 1276.5 | 3.29 | 8.63 | 243.3 | 201.1 | 30.73 |

WASM throughput improved in three of four pairs. The median increased by 9% while sampled crawl RSS rose by 0.6 MiB. Cold time rose 6% and median layout from a parsed DOM rose from 1.45 to 2.19 ms. PNG times also increased. These are small samples on a shared host, with overlapping throughput ranges. The two follow-ups exclude other engines and have separate baselines. Compare revisions within each run.

## Reproduce optional comparisons

The reports record the original cloud commit IDs. Integrating the CSS variables commit `2ccb35f` changed the revision IDs without changing any of these benchmark trees. The following development commits have the same tracked files. Use the right column for Git checkouts. Keep the original identifiers in the raw trial data.

| Cloud revision | Development revision |
|---|---|
| `b8ae933` | `d8a361a` |
| `c4972a1` | `ce091a6` |
| `2424b6d` | `cf164b5` |
| `e562d81` | `c951db9` |
| `7b77217` | `0decb60` |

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

For the follow-up, use the corresponding development revision as your main checkout and a second checkout of the named baseline. The baseline uses its own bundled WASM and needs no native build. The working directory supplies fixtures to both versions.

~~~sh
git worktree add --detach ../vein-previous cf164b5
(cd ../vein-previous && npm ci --ignore-scripts)
BENCH_BASE=../vein-previous BENCH_REV=cf164b5 BENCH_BASE_BACKEND=wasm BENCH_RUNS=4 \
  BENCH_ENGINES=base,wasm,vein BENCH_OUT=build/followup.json npm run bench
~~~

To repeat the navigation comparison, use `0decb60` as the main checkout. Make another worktree for `c951db9` and repeat the command above with its path in `BENCH_BASE`, `BENCH_REV=c951db9` and `BENCH_OUT=build/navigation.json`. The recorded baselines used archived sources and the same lockfile install as the main checkout.

Linux x64 artifacts verified for these trials were the [Obscura v0.3.0](https://github.com/h4ckf0r0day/obscura/releases/tag/v0.3.0) standard archive (SHA-256 `ec768f4ebe0148c32985e62114397a86974691e9f0364d14b24057aab4df1bdd`), `@context-dot-dev/blood-browser-linux-x64@0.1.14` (npm integrity `sha512-rS0oMTb+4RdVZUZr4UhapvFrdc31ffqAjYz+j1ZebOe2DgC6AUO3aF8w3e7w2kQdGAOYiMeTur2RtcI4W1B5YQ==`), and [Lightpanda nightly](https://github.com/lightpanda-io/browser/releases/tag/nightly) `lightpanda-x86_64-linux` (SHA-256 `9ddb60bed556cb96c821a8c02517165db75ba127e327a3630a6fc9c95e9218ad`). Nightly assets can change. No vendor binaries are included.
