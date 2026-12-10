# Pakiki Route Architect — project handover

Audit date: 10 December 2026 (Pacific/Auckland). Source/local configuration and recent project conversation were inspected. Production was not altered or freshly live-tested. See the workspace Git audit for exact local/remote hashes, branch preservation and untracked-file status.

## Purpose and objectives

Provide a local-first multi-day bikepacking planner for Pakiki. Users plan daily stops/waypoints, inspect routes and profiles, retain multiple trips, print a dossier, share planning inputs and export tracks or BiNavi courses. The standalone SPA also embeds in WordPress without requiring account signup.

## Architecture and stack

- Node.js 24 (`.node-version`); npm with lockfile v3. Resolved versions include React 18.3.1, TypeScript 5.9.3, Vite 5.4.21, Leaflet 1.9.4, Zustand 5.0.12 and Playwright 1.65.2.
- `src/App.tsx` coordinates the itinerary grid, map/profile, trip dialogs, exports and weather handoff. `src/store/useItineraryStore.ts` owns library state and routing work.
- `src/lib/routing.ts` requests Valhalla routes/elevation; `geocoding.ts` handles explicit Photon search and coordinate/full Google Maps URL interpretation. No private backend is tracked.
- `src/store/storage.ts` persists trip inputs to localStorage and track/elevation results to IndexedDB, with a localStorage fallback. `snapshots.ts` defines versioned planning-input exchange, not a full track backup.
- `src/lib/binavi/` writes local CNX/TCX courses and matches preset stops to the saved track. `render.yaml` describes static hosting; `wordpress/embed.html` is an iframe integration template.

## Completed features

- Multiple persistent trips, editable/reorderable days, confirmed starts/ends/waypoints, notes, overnight details and packing checklist.
- Bicycle routing with recognized no-path pedestrian fallback; long-request sectioning at confirmed waypoints; saved geometry, elevation profiles, route coverage and totals.
- Explicit place lookup, full Google Maps selected-pin URL input, pin-on-map selection, km/mi, map/profile responsive view.
- Spreadsheet paste, CSV/TSV mapping/preview and one-step import undo; versioned trip JSON/shared-link preview and save-a-copy.
- Day/whole-trip GPX, CSV, printable dossier, Google Maps directions handoff, and route-weather handoff with confirmed daily coordinates.
- BiNavi one-day CNX plus TCX app-sync export, automatic itinerary waypoints, optional facility preset CSV, preview/distance warnings, generic waypoint compatibility option.
- Unit tests and fixture-based desktop/mobile/browser/iframe/export/print coverage.

## Current work and previous context

Recent project conversation reported the public WordPress page at <https://shop.pakiki.net/route-architect> embedding <https://pakiki-route-architect.onrender.com>. Address lookup, long-day routing and BiNavi transfer improvements were reported shipped. Treat those as historical deployment reports until verified after migration.

The user confirmed both TCX waypoints imported into the iGPSPORT app. Wireless transfer behavior during actual standard BiNavi navigation remains unconfirmed. Do not claim app import proves the device's Distance to Next or Time to Next fields honor those course points. Standard BiNavi and BiNavi Air observations are different evidence.

At audit start the checked-out branch was `codex/binavi-release`; there was an existing untracked `wordpress/planner-intro.html` reusable WordPress intro. Preserve it independently and inspect it before staging. Do not merge unrelated branch history merely to back it up.

## Design decisions and rationale

- One saved route result per day feeds map, profile, totals, dossier and exports, so displays agree. Notes, display units and ordering do not invalidate geometry.
- Route input changes invalidate stale work through revision/key checks. Serialize provider requests and space them by at least 1.1 seconds per client.
- Use real confirmed points and explicit errors; no-path triggers walking retry, while provider failures remain visible. Long sections must meet without gaps.
- Sampling at roughly 100 metres, capped at 240 points/day, with a median filter reduces profile spikes while keeping endpoints.
- Share planning inputs with private details opt-in; route geometry remains local. A GPX preserves the computed track at export time, while JSON may reroute on a new machine.
- Export one BiNavi day at a time. A joined trip must explicitly handle discontinuities such as ferries instead of drawing false connectors.
- Provider configuration is browser-visible. Services needing private keys require a new backend/proxy design.

## Known limitations

- Browser libraries are device/profile/origin-specific; embeds can use a separate storage partition. Neither GitHub nor a Render deploy backs them up.
- JSON/share links exclude saved track geometry/elevation; notes, overnight information and packing are excluded by default. CSV also lacks the entire saved library/track state.
- Public routing/search/tile defaults are for low-volume testing. Client spacing is not a global rate limiter. Check current provider terms, attribution and allowances before promotion or ads.
- No offline tile downloader; remote place search/routing/maps require network. Saved dossiers can render from stored route data.
- Provider per-request route limits remain; users may need confirmed waypoints on long days.
- BiNavi type-7 support and countdown fields on standard-device firmware are unverified; type 0 is the conservative first test. TCX labels are shortened to ten characters. Notes stay in preview/file notes, not full device labels.
- Retraced routes cannot disambiguate intended traversal from coordinates alone. Facility matching uses straight-line one-way distance and does not prove access; unmatched stops are omitted.

## New-computer setup

Install Git, Node 24/npm and a modern browser. On macOS the current browser suite uses installed Google Chrome by default. Use locked dependencies:

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
npm test
npm run build
npm run test:e2e
```

The E2E suite serves production preview at `127.0.0.1:4175`. Without a compatible installed browser:

```sh
npx playwright install chromium
PW_CHANNEL=chromium npm run test:e2e
```

Routine browser tests intercept providers. Use `PAKIKI_LIVE=1 npm run test:e2e` only for an intentional live-provider check. Keep the same local hostname/port when restoring a browser profile; different origins have separate libraries.

## Configuration and integrations

All optional provider variables are build-time, browser-visible settings documented in `.env.example`: `VITE_VALHALLA_URL`, `VITE_ELEVATION_URL`, `VITE_GEOCODER_URL`, `VITE_TOPO_TILE_URL`, `VITE_TOPO_ATTRIBUTION`. Defaults are Valhalla at `valhalla1.openstreetmap.de`, Photon at `photon.komoot.io`, and OpenTopoMap. OpenStreetMap street tiles, external Google Maps links, route-weather and WordPress/Render are additional integrations.

Copy only needed public settings into ignored `.env.local`, or set them in Render before building. Never put secrets in `VITE_` variables. `PW_CHANNEL`, `PAKIKI_LIVE` and `CI` affect browser testing, not application credentials. No local `.env` value or secret was disclosed during this audit. Render account access, GitHub authorization, configured domains and WordPress access must be restored separately.

## Data preservation before the old laptop is surrendered

| Data | Location | Required action |
| --- | --- | --- |
| Trip index and planning inputs | localStorage `pakiki-library-v1`; legacy `pakiki-itinerary` | Export every trip as Pakiki JSON with all three private-detail options selected; verify imports on new computer. |
| Exact geometry/elevation | IndexedDB `pakiki-tracks` store `tracks`; fallback `pakiki-track:*` localStorage | Export whole-trip/day GPX and print/save dossiers. For exact complete cache restoration preserve the original browser profile/origin storage privately; JSON alone cannot do this. |
| CNX/TCX/preset files and reference courses | User-selected files/download folders, not centrally stored in repo | Copy original device samples and real preset CSVs privately; keep device/firmware test notes. The example CSV is synthetic. |
| Original spreadsheets/trip notes | User documents/downloads | Copy independently; inspect exported JSON options so private data is not accidentally omitted. |
| WordPress intro | Existing untracked `wordpress/planner-intro.html` | Include in an isolated backup branch or private off-device archive after review. |
| Build/test outputs | Ignored `dist/`, `node_modules/`, `test-results/`, `playwright-report/`, `*.tsbuildinfo`, generated Vite files | Reinstall/rebuild; copy diagnostic artifacts only if useful. |
| Environment overrides | Ignored `.env`, `.env.local`, `.env.*.local` if present | Restore privately from documented configuration. |

The JSON exporter offers opt-in Overnight details, Trail notes and Packing checklist; check all three for a personal migration copy. Save GPX/dossiers before rerouting on the new machine so a provider update cannot erase the only record of the old computed path. Also export from standalone and embedded origins if both were used. This audit did not read or export browser storage.

## Deployment and hosting

`render.yaml` defines a Render static site with `npm ci --include=dev && npm test && npm run build`, publish directory `dist`, SPA rewrite and immutable asset cache headers. Verify the Render service's actual connected repository/branch and automatic-deploy setting before pushing any migration branch; current source includes no GitHub deployment workflow. Preserve Render environment settings/domain configuration separately.

`wordpress/embed.html` contains example URLs that must match the actual HTTPS planner URL. The parent WordPress page owns guide content, iframe sizing/fullscreen link and optional ad container. The template has no ad network code or publisher ID. The existing `wordpress/planner-intro.html` is untracked and must be reviewed/preserved rather than regenerated blindly.

For any future authorized deployment, run unit/build/browser checks, select the intended Render branch/service, review preview behavior, and verify the real WordPress theme on desktop/iOS Safari (keyboard, printing, downloads, no-fill and origin storage). Updating source or documentation must not silently repoint the existing live embed.

## Prioritized outstanding tasks

1. Before migration: preserve the local-only commit/untracked intro via the workspace backup plan, export every trip with private details, preserve exact tracks/dossiers, and copy reference device files/preset CSVs.
2. Reproduce install/tests and restore one meaningful trip on the new laptop; compare day/stop/packing counts and GPX route, then restore the rest.
3. Perform the controlled two-point standard BiNavi navigation test using TCX wireless sync and a native control course; record firmware, labels and both countdown fields. Test CNX USB path separately if needed.
4. Verify provider/operator terms and hosting/deploy configuration before public promotion or monetization.
5. Consider an explicit full-library backup format carrying geometry/elevation and all planning details, with validated restore and clear privacy handling.

## Exact recommended next development task

After the migration is verified, run and document the short two-point BiNavi field test described in `README.md`: one point on a straight before the next turn, another farther along; compare Pakiki TCX wireless sync with an app-created control on the same device/firmware. Record whether labels, Distance to Next and Time to Next advance correctly. Update compatibility wording from observed evidence before modifying the serializer. The user has already confirmed app import; the unanswered question is navigation behavior on the device.

## Audit validation

Manifest/lockfile, storage/export schema, provider settings, Render Blueprint, Playwright configuration and README were inspected. Full build/unit/browser suites were not rerun by this documentation audit; run the restore commands on the new computer. No account configuration, production service or browser data was changed.
