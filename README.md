# Filmstrip

A Next.js and TypeScript editor that turns a film, a four-film recap or a month of diary entries into a social image. React Konva draws a full-resolution canvas in the browser. The responsive studio uses shadcn/ui components with Radix UI and Tailwind CSS.

## Local setup

Use Node.js 24 or newer and npm. For a fresh checkout, sign in to the Clerk CLI and link the existing Filmstrip application. Pull development keys only into a checkout without working keys.

```sh
npm ci
npx -y clerk@latest auth login
npx -y clerk@latest link --app app_3NxliyH2C2VmPjVNXwNO9fGFQtR
npx -y clerk@latest env pull --instance dev
npx -y clerk@latest doctor
npm run dev -- --hostname 127.0.0.1 --port 3077
```

Open [Filmstrip](http://127.0.0.1:3077). Choose Sign up, set a profile and choose either a public Letterboxd diary or manual search. Choose a style and review the preview. The bundled Blade Runner 2049 example has a sample rating. Selecting a new catalog title starts without a rating or user credit.

## Editing

- **Film** lets you search, import, set a rating in half-star increments, mark likes or rewatches, and select or upload art. In View all, filter TMDB artwork by language or select Textless for images with no language tag. Change film match keeps your diary data. Select a star again to clear the rating. Choosing a poster activates a compatible layout. Changing the backdrop keeps the layout, poster and framing. Use the top menu for a custom film.
- **Layout** selects Portrait, Story, Square or Wide. Choose from twelve templates for a single film. Drag the background, foreground poster or individual text elements on the canvas. For recaps, upload a background or use the active film’s backdrop. Reset framing restores their positions.
- **Layers** lets you select, hide, lock, move and resize individual elements. Use the corner handles or sliders. Snap to guides aligns the center and edges. Smart contrast samples brightness and adjusts shading. For single-film layouts without a foreground poster, it places text in the less detailed region. You can override colors and fonts per layer.
- **Style** adjusts colors, title fonts, review size and texture. Match artwork samples the current image. Named presets and Reset style affect only these appearance settings. Both preserve content, placement, visibility, template and format.
- **Text** edits film details, notes, credit and visibility. The editor warns when a review will be shortened. Safe guides are a separate overlay and stay out of the export.
- **4-film grid** has four slots. Select one to replace it or swap it with the next slot. Wide uses a single row. Other sizes use two rows.
- **Export** offers PNG and JPEG at native size or with a 2048 or 4096 pixel long edge. Larger exports retain the source artwork’s detail limit. Motion records four seconds of a light sweep or floating dust over the poster at native size in browsers with WebM recording. Keep the tab active during recording. System sharing depends on browser support. Undo and redo are available from the toolbar or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z.

- **Projects** saves named copies on the device. Select multiple copies to export a ZIP of native-size PNGs. A batch renders each project using its own layout, artwork and style.
- **On phones**, tap Film, Look, Text or Layers to open controls beneath the live canvas. Look contains Style and Layout. Tap the active tool again, Done or Expand to return to the larger canvas. In Monthly Story, select a poster and switch between Story and Crop detail while adjusting it.

## Letterboxd shortcuts and Stories

Onboarding and Profile let you check and confirm a public Letterboxd handle or profile URL. This does not verify profile ownership or grant access to private logs.

Browse diary, Use latest four and Replace with latest film share a single pending request and reuse the current account’s results for 30 seconds. Refresh in Browse diary requests a new feed.

Replace with latest film looks up the most recent dated entry, using feed order for same-day ties. It opens an editable single poster at the current canvas size. Undo restores your previous composition. The monthly suggestion loads separately and leaves the current canvas intact.

Monthly Story suggests the previous month during the first seven days of a new month when the previous month has watches. Otherwise it suggests the latest month with dated watches for the saved Letterboxd username. Opening the suggestion builds the story. You can also enter a public username. Changing the month fetches its entries automatically. Monthly Story has no diary upload. Repeat watches count separately and unrated watches do not affect the average.

With an [approved Letterboxd API client](https://letterboxd.com/api-beta/access/), set the server environment variables `LETTERBOXD_CLIENT_ID` and `LETTERBOXD_CLIENT_SECRET` for paginated monthly diary access. These are separate from TMDB credentials. Without API access, Monthly Story combines public RSS entries with the signed-in account's archive. Lookups for other usernames use only public feeds and local browser history.

- Auto uses Spotlight through 10 entries, then Grid. Spotlight features the highest-rated film on each slide. Grid balances pages of up to 20 entries. A month with 35 entries splits into 18 and 17.
- Calendar fits a month on one image. A + badge counts additional entries on a day. Choose Grid to see every poster. Titles stand in for unavailable artwork.
- Tap a poster or use Change poster to select alternate artwork, replace the image, zoom, reposition or restore it. Each watch has its own crop. Edits survive month and layout changes until you change usernames or close the editor.
- Set background and accent colors independently. All slides use the same colors.
- Set the visible credit or clear it, toggle ratings, then download a 1080 × 1920 PNG, use the share sheet where supported or save all slides in a ZIP. The app looks up poster artwork for the selected month.

## Daily diary sync

Each account with a linked public username is eligible for a daily refresh even when signed out. The server stores dated watches without review text. Viewing Monthly Story also saves current entries for the linked username. Changing or unlinking the username deletes that account's server archive. Public feed caches stay in browser storage.

The job reads each distinct linked username once per successful UTC day. A watch permalink identifies one viewing, so a later rating edit updates it and a rewatch has its own record. A feed outage leaves the previous entries available. RSS can omit older watches, new watches that scroll out between runs and deletions. The archive starts when entries are first captured.

- A self-hosted Node server runs the job at startup and at midnight UTC. It must stay running for automatic updates. The app skips this timer on Amplify and when an external sync secret is set.
- On Amplify, apply the database migrations with the app deployment and set a random server-only `DIARY_SYNC_SECRET` of at least 32 characters. Deploy [the separate AWS SAM stack](infra/diary-sync.yaml) once per environment using CloudFormation with IAM capability. Supply the exact HTTPS origin without a trailing slash as `AppOrigin` and the same secret as the masked `SyncSecret` parameter. Keep the secret out of source control, shell history and browser code. The app deployment alone does not create the scheduler.
- [EventBridge Scheduler](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-property-function-schedulev2.html) invokes the Lambda at 00:00 UTC daily. It calls `POST /api/diary/sync` using bearer authentication in batches of four usernames. Run a test invocation after deployment and verify the processed and failed counts in Lambda logs and the last daily sync time in Monthly Story. A failed run can be retried without duplicating watches. Successful profiles are skipped until the next UTC day.
- `node tests/daily.mjs` runs the scheduled handler with SQLite and simulated feeds. `node tests/postgres.mjs` checks the same archive workflow and private table permissions in embedded Postgres.

## Account storage

Clerk handles signup, login, password changes and sessions. Configure usernames and passwords as the only required sign-in factors. Disable email, phone and social sign-in. The Filmstrip form accepts 3–32 letters, numbers, underscores or hyphens and new passwords of at least 15 characters. Save the password in a password manager. There is no self-service reset without a recovery channel. New users complete Filmstrip onboarding before opening the dashboard.

Filmstrip stores profile settings, onboarding progress, Letterboxd links and projects. The private `clerk_identities` table binds each Clerk user ID to one stable workspace. New owners use `clerk/<user_id>`. Renaming a user leaves the workspace and device storage keys intact. A matching username alone never gives access to a legacy workspace.

### Before migrating an existing installation

1. Back up the application database, pause registrations and apply the Postgres migrations in order. SQLite creates its mapping table on connection. Keep development and production on separate databases.
2. Review the legacy users and resolve identifier conflicts before opening signup. Use Clerk's migration CLI with a private export, setting each imported user's external ID to `filmstrip:<original owner>`. Preserve the original username and map the original Node scrypt salt string and 64-byte digest to Clerk's `scrypt_werkzeug` format, `scrypt:16384:8:1$<salt>$<hex digest>`. Never export plaintext passwords. Run a dry run and resolve any rejected users before authorizing a real import.
3. Validate access to the original projects, onboarding state and diary in staging. Switch traffic to Clerk only after the identity mapping is verified. Old Filmstrip cookies no longer grant access. Users sign in again. Keep the previous release and its credential records available for rollback until the cutover is accepted.

The server uses a local SQLite file named `filmstrip.db` by default. For a shared hosted library, configure `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` on the server and restart Next.js. The first connection creates the tables. Use persistent storage for deployments. Existing local accounts and server projects stay in the old database when switching databases.

Sync is manual. Save a device copy and choose Upload, then Confirm. Replace on server updates a previous upload. Download copy creates a separate local project. Deletions affect only the selected location. The sync request limit is 8 MB including embedded artwork, gallery data and the thumbnail. Hosting providers can impose a smaller limit.

## Data and services

The app stores drafts, named projects and presets under per-account keys in browser IndexedDB. Earlier device projects can be copied from Library. Only import your own work on a shared device. Uploaded JPG, PNG and WebP images stay local until you explicitly upload a project. Avoid simultaneous edits in multiple tabs. Clearing site data clears these drafts. Downloads are separate files.

- **Letterboxd** accepts a public handle, profile URL or public review link including boxd.it short links. Reviews outside the recent feed use public page metadata when available, so the date can be the publication date. Import diary.csv or reviews.csv from an account export for older entries. The CSV is parsed locally. Only selected entries trigger catalog lookups. Filter by calendar year, month or week beginning Monday, then choose the latest four watches, highest-rated films or most-watched films. Rankings cover only the loaded entries within that period. Repeated titles are grouped by title and year, using the highest rating or the watch count. A recap contains at most four entries.
- **Catalog** uses Cinemeta and MetaHub by default. Coverage varies by title. A matching title and year are used for diary enrichment when no matching catalog ID is available. Check ambiguous matches before exporting. Some titles lack artwork or credits.
- **TMDB** is optional. To enable its expanded artwork and logo galleries, add TMDB_API_KEY or TMDB_READ_TOKEN to the existing local configuration and restart Next.js. The token is only used in the server route. The project includes a small local selection from [TMDB’s Blade Runner 2049 gallery](https://www.themoviedb.org/movie/335984-blade-runner-2049/images/backdrops). This product uses the TMDB API when configured but is not endorsed or certified by TMDB.

Before publishing, check provider terms, attribution and artwork permissions, review imported text, and configure hosting request limits. For public signups configure HTTPS, request rate limits, storage quotas and backups.

## Amplify Gen 3

The project uses the [Amplify CLI workflow](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.md). Use Node.js 24 or newer and AWS CLI v2. The Next.js adapter builds the server and static assets. The server uses Amplify Postgres when Amplify supplies its backend environment. Set the matching Clerk instance's `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` for the build and `CLERK_SECRET_KEY` only on the server. Complete the migration checklist above for existing installations. The Data API has no access to Filmstrip's tables. The local SQLite database, its users and uploaded projects are not copied to AWS.

For a local Amplify stack, start Docker or Finch and run `aws amplifygen3 local run`. For the ordinary SQLite development server use the Local setup instructions above. Run `node tests/postgres.mjs` to exercise the migration and account queries with embedded Postgres.

For a first preview, run `aws login`, `aws sts get-caller-identity`, `aws amplifygen3 app list` and `aws amplifygen3 app get --app filmstrip` with the intended account and region. Only create the app if the name is unused. Check that any existing app belongs to this project before deploying.

```sh
aws amplifygen3 create --name filmstrip
aws amplifygen3 var set TMDB_API_KEY --secret --env preview
aws amplifygen3 deploy --env preview
```

The secret command prompts for the optional key. Never put it in the config file. Check the preview URL, including signup, project saves and artwork search. Commit the configuration and migrations with the project. Keep local state, generated bundles, secrets and database files out of uploads.

## Verification

```sh
npm run typecheck
npm run build
```

Run a local server with a disposable file database and a Clerk development instance. For browser tests, supply the same development keys as `CLERK_SECRET_KEY` and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` in the test process. Use `npm test` to exercise signup, onboarding, the dashboard and the editor in Chromium. These tests create temporary Clerk development users and remove them during cleanup. Discard the test database afterward. Set `CHROME_PATH` to a local Chromium-compatible executable if needed. Set `BASE_URL` to override the default local address. Use `TEST_LOCAL_ACCOUNTS=1` to include project sync and account isolation. The direct SQLite, Postgres and monthly API tests use synthetic identities and need no Clerk credentials.
