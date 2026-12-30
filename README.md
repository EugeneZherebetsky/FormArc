# FormArc — Strength, Mobility & Workout Tracker

A personal training web app built with React 19, TypeScript, Vite, and **Cloudflare Workers + D1 (SQLite)** — covering **744 illustrated exercises** across bodyweight, resistance bands, dumbbells, barbells, kettlebells, cables, machines, and mobility/mat routines, with custom daily plans, 7 quick-start presets, timed hold targets, MET calorie estimates, and an 8-week progression tracker.

## Features
- **Guided Workout Player**: Pre-workout safety check and 5-minute warm-up checklist matched to the workout's equipment (`src/data/routines.ts`). Both lists can be edited (library exercises, own moves, order, reps or time), with built-in hold timers, set-by-set rep and band strength logging (with superset grouping), full-screen rest countdown timer (`±15 s`, custom time, pause, audio/vibration cues, "Up next" preview), 5-minute cool-down stretches, and session summary with RPE and notes.
- **Custom Daily Plans & Quick-Start Presets**: Build up to 10 custom daily plans — start blank or load one of **6 curated 1-tap preset templates** (**Full Resistance Band**, **Lower Back Mobility & Core**, **Bodyweight Full Body**, **Dumbbell Full Body**, **Barbell Strength**, and **Kettlebell Conditioning**). Supports reordering, custom sets/reps/rest/supersets, and per-exercise **Bodyweight / Band / Weight (`kg`/`lb`)** load selection.
- **Multi-User Accounts & Server-Side Sync (Cloudflare D1)**: Open username + password sign-up backed by PBKDF2 password hashing (8+ character passwords), `HttpOnly` session cookies, per-IP rate limiting on sign-in and sign-up, and a 15-minute lockout after 10 failed logins for a username. Every user shares the 744-exercise library while their custom plans, workout history, and settings are strictly isolated per account in Cloudflare D1 SQLite (with offline-first local caching).
- **Training Programs**: Start and end dates, a goal, a day plan per weekday, weekly focus, weight and walking targets, breaks, and optional daily nutrition targets. Saving a program fills the schedule and leaves your own changes to it alone.
- **Body Data**: Weight, eight body measurements and walking distance by day.
- **Printable Report**: One page to save as PDF from the browser's print window, for a program or any period of up to a year: planned and completed workouts, day plans, sets per muscle group, strength progress, weight, measurements and walking.
- **Automatic Progression**: When every set reached the top of the rep range last time, the next workout of that plan suggests one step more weight or the next band, from the bottom of the range. One tap takes it, another goes back. Steps: 2.5 kg (1 kg below 10 kg) or 5 lb (2.5 lb below 20 lb). The rules are in `src/lib/progression.ts` and shared with the Android app through `test/fixtures/training-rules.json`.
- **Workout Schedule & 8-Week Progression** (signed-in users): Plan upcoming trainings from your custom plans, and track your current week and phase (Learn → Build → Push → Recover), with flags for exercises that are ready to progress. Older scheduled workouts that used the original Workout A/B program keep working.
- **Exercise Library, History & Guide**: **744 total exercises** — 16 unique core resistance band illustrations (8 exact duplicates were replaced by their RepDB equivalents) plus the **entire 728-exercise RepDB Free Tier** bundled locally in `public/repdb/` (**1,231 flat 512×512 WebP illustrations**, **29 muscle icons**, **64 equipment icons**, target & secondary muscles, body part, category, difficulty, mechanic, force type, and **MET calorie estimates** — zero external CDN or API calls). Includes equipment/category/difficulty/muscle filters, per-exercise charts of the heaviest weight or band and of total reps, monthly calendar, full training guide, EN/RU UI localization, Light/Dark/Auto theme, and JSON backup export/import.

## Development
```bash
npm install
npm run dev          # Frontend dev server (localStorage only)
npm run build        # Type-check app + worker and build ./dist
npm run lint         # oxlint
npm test             # Vitest: worker API tests (in-memory SQLite) + app logic tests
```

### Local Full-Stack Dev (Worker + Local D1 SQLite)
```bash
npm run build
npm run db:migrate:local
npm run dev:worker   # Serves ./dist + /api/* with local SQLite D1
```

## Cloudflare D1 Setup
1. **Create the D1 database** and set `database_id` in `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create bandfit-db
   ```
2. **Apply SQL migrations** to your remote D1 database (tables are also auto-initialized on first request):
   ```bash
   npm run db:migrate:remote
   ```
3. Deploy (or merge to `main`), then each user can tap **Create account** or **Sign in** with their own username and password.

## Google Sign-In Setup (Optional)
1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an **OAuth 2.0 Client ID** (Application type: **Web application**).
2. Add your Authorized Redirect URI:
   - Production: `https://fit.ezherebetskii.com/api/auth/google/callback`
   - Local Wrangler dev (optional): `http://localhost:8787/api/auth/google/callback`
3. Add the two secrets to your Cloudflare Worker (`bandfit` → **Settings → Variables and Secrets**, or via Wrangler):
   ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```
4. Once both secrets are set, **Continue with Google** and **Link Google** buttons appear automatically in the app.

## Mobile App API
The Android and iPhone apps sign in to the same accounts and use the same `/api/*` routes as the website. They send their session token as `Authorization: Bearer <token>` instead of a cookie.

| Route | Body | Result |
| --- | --- | --- |
| `POST /api/auth/mobile/google` | `idToken`, optional `createAccount: true` | `token`, `expiresAt`, `created`, `user` |
| `POST /api/auth/mobile/google/exchange` | `code`, `verifier`, optional `createAccount: true` | same |
| `POST /api/auth/mobile/login` | `username`, `password` | same |
| `POST /api/auth/logout` | none | cancels the token |

- Without `createAccount`, an unknown Google account gets `404` with code `account_not_found`, so the app can offer to link an existing password account first. To link, sign in with the password, then send the Google token with the bearer token.
- The iPhone app uses the website's Google sign-in: it opens `/api/auth/google?app_challenge=<base64url SHA-256 of a random verifier>` in a sign-in window, which ends at `formarc://auth?code=...` (or `?error=...`). It then trades the code and the verifier for a token at `/api/auth/mobile/google/exchange`. A code works once, for 5 minutes.
- A token expires after 90 days without use.
- `GOOGLE_MOBILE_CLIENT_IDS` in `wrangler.jsonc` lists the client IDs that Google ID tokens may be issued to. Each is a **Web application** client ID, the app's `google_web_client_id` in `res/values/strings.xml`.
- Programs, body data and edited warm-ups are `tracking` items: `{ kind, id, updatedAt, value }`, with `value: null` for a deleted one. `kind` is `program` (value: the program), `body` (id: `2027-01-04.weight`, value: a number in kg, km or cm) or `routine` (id: `warmup` or `cooldown`, value: `{ moves }`, see `RoutineMove` in `src/lib/tracking.ts`; `null` is the standard list). `GET /api/sync` returns them, and `POST /api/sync/push` (`tracking`) and `POST /api/tracking` (`items`) save them. The newest version of each item wins. Times ahead of the server clock are stored as `serverTime` from the reply, so a client must take that time over for the items it sent.
- `POST /api/sync/push` keeps the newest version of plans and settings (`updatedAt`). It returns `rejected` (items it could not save), `stale` (the server has a newer version) and `skippedPlans` (over the limit of 10). Times of plans, settings and plan deletions ahead of the server clock are also stored as `serverTime`. A workout that ends ahead of it is moved back to end at `serverTime`.

## Android app updates
The Android app updates itself from here (`worker/androidReleases.ts`). None of these routes needs a FormArc account.

| Route | Result |
| --- | --- |
| `GET /api/android/latest` | `versionCode`, `versionName`, `size`, `sha256` and `url` of the published version, or `404` |
| `GET /api/android/apk/<versionCode>` | that APK (the live version and the one before it are kept) |
| `GET /api/android/download` | the latest APK, the link for new phones |

- The Android repository's build of `main` uploads each new version with its `scripts/publish-apk.sh`. How to release is in that repository's README, under "Releasing an update".
- Uploads come in on `bandfit.ezherebetsky.workers.dev`, because the bot protection of `ezherebetskii.com` answers GitHub's computers with a challenge page. Keep `workers_dev` on.
- Uploads are accepted only with the token GitHub gives that workflow on `main`, so there is no key to store. If the Android repository, its `android.yml` or the branch `main` is renamed, change the constants in `worker/androidReleases.ts`.
- APKs are stored in Workers KV (binding `APP_RELEASES`), split into parts because one value holds at most 25 MiB. The first deploy creates the storage, so nothing has to be set up. Pull-request previews have no such storage and answer `503`.

## MCP Server (AI Assistants & Bots)
FormArc exposes a per-user **Streamable HTTP MCP** endpoint at `https://fit.ezherebetskii.com/mcp` authenticated via personal API tokens (`Authorization: Bearer fa_...`, SHA-256 hashed in D1).

1. Sign in to FormArc and open **Settings → MCP & bot access**.
2. Create a **Read-only** or **Read & Write** token and click **Copy MCP JSON config**.
3. Paste into your MCP client (Claude Desktop, Antigravity, Cursor, or custom bot):
   ```json
   {
     "mcpServers": {
       "formarc": {
         "url": "https://fit.ezherebetskii.com/mcp",
         "headers": {
           "Authorization": "Bearer fa_your_token_here"
         }
       }
     }
   }
   ```
- **Read tools**: `get_training_summary`, `list_sessions`, `get_exercise_progress`, `list_plans`, `get_schedule`, `list_programs`, `get_body_metrics`, `get_weekly_checkin`, `search_exercises`. `list_plans` returns the loads the next workout starts with, not the ones the plan was saved with. The equipment filter `band` finds both resistance and loop bands.
- **Write tools** *(only when token has `Read & Write` scope)*: `save_plan`, `schedule_workout`, `unschedule_workout`, `log_body_entry`. Programs are read-only here, because saving one also fills the schedule, which only the website does.
- **Weekly check-in**: `get_weekly_checkin` returns one week next to the week before it, with program targets, missed workouts and exercises ready for more. The prompt `weekly_checkin` tells an assistant how to go through it and to ask before changing anything.

## Shared with the Android app
A daily job in [FormArc_Android](https://github.com/EugeneZherebetsky/FormArc_Android) copies these from `main` and opens a pull request there when they changed:
- `public/repdb/` and `public/exercises/`: exercise data and pictures
- `src/data/presets.json`: preset plans, with weights in kg
- `test/fixtures/training-rules.json`: test cases that both apps must pass

Keep these paths, or change them in the Android repo's `scripts/sync-from-web.sh` too. Everything else, such as screens and the code behind the rules, has to be ported by hand.

## Opening without internet
- `sw/sw.js` is the service worker. `npm run build` writes it to `dist/sw.js` with the list of the app's files and their hashes (`vite.config.ts`). A new file outside `/assets` that the app needs offline must be added to `OFFLINE_FILES` there.
- App files open from the device. A new version downloads in the background, and the app then offers **Update**. It also takes over once every FormArc tab is closed.
- Pictures of the plans' exercises are saved ahead (`src/lib/offlinePictures.ts`), others when they are first seen. `/api` and `/mcp` are never cached: the app keeps its own copy of the account's data.
- The service worker runs only in the built app, not in `npm run dev`. Test it with `npm run build` and `npm run dev:worker`.
- To switch it off, publish a `sw/sw.js` that deletes the `formarc-*` caches and unregisters itself. Removing the file isn't enough, because browsers keep the old one.

## Internal names
The app was first called BandFit. Some internal identifiers keep that name on purpose, because renaming them would break existing deployments or user data:
- Cloudflare Worker `bandfit` and D1 database `bandfit-db` (renaming creates new resources and moves the custom domain).
- Cookies `bandfit_session` / `bandfit_oauth_state` (renaming signs everyone out).
- Browser storage keys `bandfit.*` (renaming hides existing local data unless migrated).

## Attribution
- Exercise data by [RepDB](https://repdb.co) (Free Tier, bundled for in-app use).
