# Prospect

A desktop app for finding local businesses to pitch website-as-a-service to.

Start it from the **Prospect** shortcut on the Desktop, or run `npm start` in this folder.

## How it works
1. **Let's start**: the globe flies into Singapore and finds your location (browser location, then your IP address, then central Singapore if both fail).
2. **Radius**: drag the slider or type a distance (`8`, `2.5 km`, `800 m`, `all`) from 500 m up to **All of Singapore**. Anything bigger, even `100000`, is capped at all of Singapore. If results are showing, changing the radius re-scans straight away (free data) or asks first (Google).
3. **Start search**: sends a pulse out from your heat marker. Each blue marker is a business; the bright white-blue ones have **no website**.
4. Click a marker or a list row to see its industry, services, address, phone and hours. **View site** opens the business website in the floating window. Drag the window by its top bar and resize it from the corner.
5. To search somewhere else, type a place, postcode or `lat, lon` in the top-left box. The target button takes you back to your own location.
6. **Export CSV** saves the current filtered list.

**Singapore only:** results are cut at Singapore's official border (`app/sg-boundary.json`, from OpenStreetMap, including territorial waters). Johor Bahru, the rest of Malaysia and Indonesia never appear, places outside Singapore can't be searched, and everything outside the border is dimmed on the map.

## Data sources (Settings, top right)
- **OpenStreetMap** (default, free): the first search downloads all of Singapore (about 7 MB, 1 to 3 minutes) and keeps it for 14 days, so every later search is instant. Shift+click **Search again** to force a fresh download.
- **Google Places**: paste a Google Maps Platform key with **Places API (New)** enabled. Google gives more detail (ratings, more websites and phone numbers) but bills per request, and the count grows with the radius: about 60 to 80 for 15 km on Quick (150 to 220 on Thorough), and about 230 for all of Singapore (570 on Thorough). Results are cached for 7 days.

Cached data lives in `%APPDATA%\prospect\search-cache`.

## Dev
- `app/`: UI (MapLibre GL globe, plain JS and CSS)
- `main.js`: window, local file server, data fetching, caching
- `smoke.js`: scripted UI run with screenshots (`$env:PROSPECT_SMOKE='<dir>'; npm start`)
