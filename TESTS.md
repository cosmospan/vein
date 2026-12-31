# Verification report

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
