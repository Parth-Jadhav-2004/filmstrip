# Filmstrip performance report

## Returning to the dashboard

Opening `/` with a valid session now renders the dashboard in one request. The server streams up to six recent drafts and six saved copies while the browser loads the workspace. The full library still checks for additional records, and pending edits trigger a fresh read after sync.

| Median time from navigation | Desktop before | Desktop after | Mobile before | Mobile after |
| --- | ---: | ---: | ---: | ---: |
| First contentful paint | 268 ms | 164 ms | 540 ms | 360 ms |
| Cloud draft visible in the layout | 669 ms | 171 ms | 1,459 ms | 547 ms |
| Client shell mounted | 541 ms | 414 ms | 1,249 ms | 1,089 ms |

These are five repeat visits per build, alternating local production builds in Chromium after visiting `/dashboard` to warm each cache. The test used one development Clerk session, local SQLite, one cloud draft and no linked diary. Desktop used 80 ms latency and 20 Mbps download. Mobile emulation used 150 ms latency, 5 Mbps download and 4× CPU throttling. A draft counts when its title first has a layout box. The mount measurement tracks the first viewport update in the client shell. Neither metric measures the time to open the editor. Hosted database latency, authentication refreshes and physical phones may give different results.

Run `node tests/reopen.mjs` with the environment described below to check one build. It verifies that opening the site skips the redirect and the separate library request, that navigation works, and that the seventh draft appears in Library.

## Earlier in-app performance work

Two interactions passed the 10× target. The full template shelf loaded 19× faster, and repeating a title search in the same workspace was 84× faster. A new title search still takes about 0.86 seconds in this test.

## Browser measurements

These results compare local production builds immediately before and after this optimization round. The baseline already includes the previous navigation and onboarding release. Times are medians of three fresh Chromium sessions. The tests use temporary Clerk development accounts and a local database. They do not measure production traffic or real TMDB latency.

| Interaction | Before (ms) | After (ms) | Speedup | Measurement |
| --- | ---: | ---: | ---: | --- |
| All 12 template thumbnails | 931 | 49 | 19.0× | First byte of the templates page to all 12 images loaded |
| Six Home thumbnails | 326 | 53 | 6.2× | Library to Home until the six recommended previews loaded |
| First title search | 855 | 859 | ≈1× | Filling the query to matching results on screen |
| Repeat title search | 840 | 10 | 84.0× | Same query after closing and reopening search |
| Open a diary film | 495 | 212 | 2.3× | Click to editor controls and canvas, before all artwork necessarily finishes loading |
| Diary film saved | 2009 | 1059 | 1.9× | Click to cloud confirmation, including the metadata lookup |
| Sample poster saved | 1609 | 632 | 2.5× | Click to cloud confirmation for a new sample poster |

The browser test adds 400 ms to each library request and uses fixed 400 ms catalog and monthly responses. The diary and artwork use fixtures. The opening and saving intervals overlap. Adding all rows together would double-count some work.

### Three runs per build (ms)

| Interaction | Before | After |
| --- | --- | --- |
| All 12 template thumbnails | 931, 916, 933 | 65, 49, 48 |
| Six Home thumbnails | 331, 320, 326 | 53, 53, 62 |
| First title search | 870, 854, 855 | 859, 864, 859 |
| Repeat title search | 857, 840, 840 | 10, 7, 10 |
| Open a diary film | 521, 492, 495 | 189, 222, 212 |
| Diary film saved | 2041, 2008, 2009 | 1027, 1059, 1070 |
| Sample poster saved | 1609, 1606, 1624 | 632, 662, 630 |

## Where the time went

- **Template rendering.** The dashboard used to render six or twelve full-size Konva canvases in sequence and encode a JPEG for each tile. It now loads pre-rendered WebP examples. Thumbnails carry no personal credit. The editor still applies the account’s settings and renders the full-size design. Regenerate the examples if the template designs change.
- **Search.** Exact public title results are cached for up to two minutes, with a maximum of 32 queries per mounted workspace. The first lookup and identical repeat together sent one search request instead of two. Private diary entries and review imports stay outside that cache. A new query retains the 420 ms debounce and server-side request pacing. A 4 ms difference on a cold search is too small to interpret.
- **Editor.** Eligible diary entries open from their existing artwork while details load. Editing a title no longer triggers repeated lookups for the same catalog ID. The renderer reuses decoded images and font loads. Project lists filter by account before reading large project bodies from IndexedDB.
- **Cloud saving.** An already saved local draft starts uploading without the 1.1 second typing delay. When metadata is loading, the first upload can include those details. The normal delay still protects against an upload for every keystroke.
- **Initial load.** Guest pages are pre-rendered separately from the signed-in workspace. The app still checks Clerk sessions on the server. First-party Next.js JavaScript on the landing page fell from 1,071,636 to 739,784 decoded bytes (31% less). That excludes third-party scripts and is not a network transfer or time measurement.
- **Artwork.** The six distinct images on the creation cards total 55,386 bytes instead of 929,614 bytes (94% less). Smaller display variants leave original editor and export assets available.
- **Diary database.** A 50-entry import uses one upsert statement instead of 50. Median transaction time on local PGlite fell from 11.11 to 1.69 ms (6.6×) across nine timed inserts after three warmups. This excludes Letterboxd and hosted network latency. Larger imports use chunks of 200 with the same account and profile checks.

## Verification

Production build, TypeScript, account signup and recovery, redirects, background save retries, stale-write protection, offline sync, editor and mobile workflows, image and video export, monthly recaps, scheduled diary sync, SQLite, Postgres and catalog pacing tests passed. The delayed metadata test held a catalog response while the title and director were edited and verified both edits survived.

## Repeating the measurements

Use a local production build and isolated test database with a development Clerk instance. Supply the same development keys to the server and test process, set `BASE_URL` to the local server, and set `CHROME_PATH` if Playwright's browser is installed outside its default location. Run `npm run test:performance`. The browser and database benchmarks include assertions for reuse and batching in the optimized version.

Network conditions, device speed, artwork size, cache freshness and provider queues affect real user timings. No single app-wide multiplier follows from these tests.
