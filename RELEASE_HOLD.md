# Vein release hold

**No npm publication, GitHub release, or release deployment until Vein surpasses Blood Browser on every required runtime and correctness metric.** Development commits, local packages, and testing can continue. This file keeps the staged package private and blocks the npm and release deployment workflows even after a license is added.

[Distribution size](BENCHMARKS.md#distribution-size) is informational. Prioritize substantial improvements in throughput, latency or runtime memory. A larger package is acceptable when it delivers a clear performance or runtime-memory advantage. Report PSS and peak RSS separately from installed bytes.

## Evidence still required

Use [Blood Browser's benchmark definitions](https://github.com/context-dot-dev/blood-browser/blob/main/docs/BENCHMARKS.md) and review any updates before a release decision. The reviewed document had Git blob `a1322971f2e8305ba3cf79cb91f1956e63703063`.

| Workload | What remains open |
| --- | --- |
| Public Puppeteer script and 933-page crawl | Both script timers, script PSS, crawl time, CPU time and PSS. [Vein's 997-page loopback crawl](BENCHMARKS.md#checked-navigation-at-587ad3f) uses a different workload and driver. |
| 240-page replay | Markdown throughput with scripts on and off, peak memory, HTML throughput, CPU per page, peak memory and failures. The original recordings are unavailable publicly. Scripts are unsupported in Vein. |
| Startup and rendering | Cold time to PNG and PSS, warm latency over 32 pages, concurrent PNG and Markdown throughput at 16, and output correctness. [Cold startup and PSS](BENCHMARKS.md#cold-cli-startup) trail Blood Browser. The [warm static service](BENCHMARKS.md#warm-http-service) led on throughput and used more memory. The upstream page mix remains unverified. |
| Checkout automation | New-context CDP and WebDriver session timings, including the checkout. Vein currently lacks these interfaces. |

Use the actual release candidate, comparable configurations and the same machine, inputs, output checks, process boundaries and concurrency for each pair. Record versions, repetitions, raw results and variability. Report cold and warm measurements separately. Preserve results for failures and timeouts. Do not count an unsupported, unmeasured, incomparable or tied result as a win. A tie at a natural floor such as zero failures remains a tie.

Keep this hold in place until the evidence demonstrates the condition above. Review the results before removing this file. A passing CI run alone never lifts the hold.
