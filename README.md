# Pakiki Route Architect

A local-first, multi-day bikepacking planner. The React app can run standalone or inside a WordPress page. One saved Valhalla result per day supplies the route map, elevation profile, trip totals, dossier and GPX.

## Run locally

Use Node 24. On a fresh checkout run the following in this directory:

~~~sh
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
~~~

Open the URL Vite prints. Use the same hostname and port on return visits to access the same browser library. Maps, live routing and remote place search require an internet connection.

## First ride

1. Click **Load example trip**. This creates a separate Central Otago itinerary, Clyde to Alexandra to Chatto Creek. Wait for both days to show a route. Click the day number to inspect it. On a phone, switch to **Map & profile**.
2. Edit Start, End or Waypoints. Press Enter or Tab, or click away, to commit. Escape discards the current cell edit. Coordinates use latitude, longitude. Separate waypoints with semicolons. Paste a street address or place name, choose **Find place**, and confirm the matching street number and town. The search uses OpenStreetMap, so it may not have every address that Google Maps shows. You can paste a full Google Maps address-bar URL for a selected pin instead. Pakiki uses the pin coordinates when present, never the map centre. If you have a short share link, open it first and copy the full URL, or use **Pin on map**.
3. Add an overnight stop and trail notes, reorder a day, switch km/mi, and refresh. The library restores the trip and selected day. The distance and moving time cover routed days. The ascent counter reports its own coverage.
4. Open **Dossier & packing**, add a checklist item and select **Print / save PDF**. The print view includes each day's route outline, profile, warnings and notes. It can render from saved data when providers are unavailable.
5. Try **Day GPX**, **Export GPX** and **Export CSV**. Whole-trip GPX contains a separate track segment for each completed day. A confirmation identifies days that would be skipped. Google Maps opens a separate set of directions and may pick a different path.
6. Open **Share trip**. Notes, overnight details and packing are opt-in. Stop names and coordinates are always in the share. Open the link in another tab to preview, then **Save a copy**. A Pakiki JSON trip file carries the same selected planning inputs when a link is too large. GPX preserves the track calculated at export time.

## Import and save

Paste spreadsheet cells into the grid or open **Import** to paste CSV/TSV or choose a file. Preview the rows, map columns and choose append or replace. The next itinerary edit ends the one-step import undo. A JSON trip file opens as a separate copy. Try these tab-separated rows:

~~~tsv
Start	Waypoints	End	Accommodation	Notes
Clyde		Alexandra	Alexandra	Check supplies
Alexandra		Chatto Creek	Chatto Creek	Meet at finish
~~~

CSV preserves named coordinates and waypoint order in its extra **Pakiki stops v1** column. Keep that column for a round trip. Imported rows with changed names need their new places confirmed. CSV contains accommodation and notes.

The versioned library index and inputs use local storage. Track geometry and elevation samples use IndexedDB with a local-storage fallback. The old prototype's draft is migrated on first open. Old estimated elevations and geometry are recalculated. Unknown names from the prototype need reconfirmation because its coordinates could belong to an earlier place. Browser data is specific to the device, browser, and origin. An embedded session may have a separate storage partition from a full-screen session.

## BiNavi day courses

Select a completed day and choose **Export to BiNavi** beside **Day GPX**. The waypoints in that day's **Waypoints** field are included automatically as native course points, even on previously saved tracks. A waypoint entered as bare coordinates gets a label such as **Waypoint 1**. Review the preview and download the CNX. A UTF-8 preset CSV is optional and only adds extra points; its radius does not filter out itinerary waypoints. The CSV is reusable across days and trips; it stays on your computer and is not added to a shared itinerary. Example with synthetic coordinates:

~~~csv
name,lat,lon,category,notes,radius_km
"Camp, Hāwea",-44.990,169.002,campsite,"Check access, then turn off",0.5
Demo tap,-44.9896,169.001,water,Refill bottles,
~~~

For a quick desktop check, load the Central Otago example trip, select Day 1 and open [the demo preset CSV](examples/binavi-central-otago.csv) in the export dialog. Expect two matches and one excluded distant shop at the default radius. These are synthetic labels, not verified facilities.

Only name, lat and lon are required. Use the **real facility location**. Each unique match creates a point on the saved track, not a detour to the facility. Distance off-track is one-way and straight-line; it says nothing about access. The default radius is 2 km; a preset can narrow it but cannot widen it. Text in Overnight stop has no location of its own. Confirm the day-end coordinates only if that is actually where the overnight stop is; otherwise supply its coordinates in the CSV.

The preview orders stops by distance from the start. It warns about other passes at least 500 m away along the track and points within 100 m of each other. Equally close passes use the earlier visit. A coordinate alone cannot identify the intended traversal of a retraced path; use separate courses if that distinction matters. Unmatched stops are omitted, and a course with no points is valid.

The local writer uses the saved geometry and interpolated profile (zero heights with a warning if unavailable). Water, food and resupply use supply-point type 7; camps, huts, accommodation and other categories use waypoint type 0. For the first test on a standard BiNavi, select **Use generic waypoints for all stops**. This uses type 0 for every stop without changing its name or position. Both native reference courses use type 0; neither proves support for type 7 on that firmware. Notes stay in the preview, not the device label.

The export follows the supplied standard BiNavi XML layout: `Route` with `Encode=2`, `PointCount` before `Points`, and an ID-prefixed filename. No turn cues are authored. This release exports one day, not a joined trip: future joining must check continuity and flag gaps such as ferry crossings rather than drawing a connecting line.

### First on-device test

To carry the points across, use the CNX USB procedure below. The BiNavi manual documents GPX and TCX app import, not native CNX import. Pakiki's **Day GPX** is a track-only export and does not sync these points.

**Download TCX for app sync** in the BiNavi dialog exports the same route and previewed stops as TCX `CoursePoint` records. The points have imported into the iGPSPORT app in user testing, but check for both labels during device navigation before relying on them. The dialog includes transfer instructions and a link explaining the GPX waypoint limitation. TCX shortens labels to 10 characters; the full names are included in the file's notes.

1. Plan a short familiar ride. Put one clearly named stop on a straight section well before the next turn, and a second farther along. Record the preview distances. Create an equivalent course with the same two points in the iGPSPORT app as a control.
2. Connect the BiNavi by USB in file-transfer mode. Keep the original course. Copy the exported XML **.cnx** into **iGPSPORT/Courses/** using its generated filename, safely eject, select the course and start navigation. If the device already has a course with the same filename, back it up before replacing it.
3. Approaching the first stop, check the label and whether **Distance to Next** counts down to the stop or the later turn. Watch **Time to Next** as your speed changes. Pass the first stop and check whether both fields advance to the second.
4. Repeat with the app-created course. Record device model, firmware, labels, field behaviour and any differences. The supplied native Basin circuit and Kingston to Lincoln hut XML contain seven and nine waypoints respectively. Matching the file structure does not establish how the device displays those points. The [published BiNavi Air observation](https://github.com/tommasopasini/igpsport-binavi-poi/blob/main/BINAVI_NOTES.md) concerns a proximity countdown, not verification of either dashboard field on the standard BiNavi.

## Verification

~~~sh
npm test
npm run build
npm run test:e2e
~~~

The end-to-end suite builds the production app and starts a loopback preview on port 4175. It uses the installed Chrome on macOS. On a machine without a compatible browser, install Chromium with **npx playwright install chromium** and use **PW_CHANNEL=chromium npm run test:e2e**. The suite exercises desktop and phone-sized layouts, imports, real downloads, printing, sharing, saved geometry and a separate-origin iframe. Routine tests intercept map, routing and search requests to keep them repeatable and avoid public-service load.

For a single **live** browser check with public NZ locations, run **PAKIKI_LIVE=1 npm run test:e2e**. This selects the live test instead of the fixture suite. It checks Clyde to Alexandra, real elevation, the map overlay and tile loading. Use this manually when verifying provider configuration.

## Routing and providers

Provider URLs are build-time settings documented in **.env.example**. Copy the needed settings into **.env.local** for development or set them in Render before building. Values prefixed with **VITE_** are visible to the browser. A service requiring private credentials needs a server-side proxy.

- Each confirmed day requests bicycle routing with Valhalla's cross-bike profile. Only a recognized no-path response triggers a pedestrian retry for that whole day. Service errors remain visible with a retry action. Walking results use the walking duration.
- If the provider rejects a long request, Pakiki retries in shorter sections at confirmed waypoints and keeps the result as one day. Add a waypoint on your intended route whenever a single pair is too far apart. Independently routed sections must meet without a gap; if they don't, move the indicated waypoint onto the intended road or trail. Pakiki can't raise the provider's own per-request limit.
- Each Valhalla leg is decoded independently at polyline6 precision. The elevation request samples the assembled track approximately every 100 metres, up to 240 samples per day. Profile x-coordinates represent distance along the route. A three-sample median preserves endpoints and reduces single-sample spikes. Missing heights produce an unavailable profile. The track is retained and elevation can be retried separately.
- One routing worker serializes days and spaces provider requests by at least 1.1 seconds per client. It reuses recent successful results for identical inputs. Notes, ordering and display units do not invalidate geometry.
- The defaults are for low-volume interactive testing. Before enabling public traffic or ads, select routing, search and tile services whose operator terms, traffic allowances, attribution and caching rights cover your use. Client-side spacing is not a site-wide rate limiter. The public Valhalla server asks published apps to identify themselves and notify its maintainers. Photon search runs only on explicit request. Map tiles are requested for the displayed map; the app has no offline tile downloader.

[Valhalla demo server](https://github.com/valhalla/valhalla#demo-server) · [Valhalla elevation API](https://valhalla.github.io/valhalla/api/elevation/) · [Photon demo service](https://github.com/komoot/photon#demo-server) · [OpenTopoMap credits](https://opentopomap.org/credits) · [OSM street tile policy](https://operations.osmfoundation.org/policies/tiles/)

## Render and WordPress testing

1. Connect the project's Git repository to a **Render Static Site** using the included **render.yaml** Blueprint. It installs locked dependencies, runs the unit tests and production build, publishes **dist**, and enables pull-request previews. Confirm the intended workspace, service name and plan on Render before creating the service.
2. Open the Render preview directly and run the first-ride checks. For a stable production origin, configure your chosen planner subdomain. Preview URLs and the production domain have independent browser libraries.
3. Add **wordpress/embed.html** to a Custom HTML block on a staging WordPress page that permits iframes. Replace both example URLs with the actual HTTPS planner URL. The host page owns its searchable guide content and the full-screen link. If the site strips the style element, move those scoped rules into the theme's Additional CSS.
4. The embed provides one reserved ad container on the parent page: a desktop rail when space permits and an in-flow placement below the tool on narrower screens. No ad network script or publisher ID is included. Connect your existing consent-managed placement in WordPress when approved for monetization. Verify keyboard use, no-fill, printing, downloads and iOS Safari inside the actual theme.

[Render static sites](https://render.com/docs/static-sites) · [Render Blueprint specification](https://render.com/docs/blueprint-spec)
