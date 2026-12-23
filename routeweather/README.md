# Route Weather

Plan a drive: enter a start, an end and a departure time (up to 16 days out). The page finds the route, estimates when you will reach each stop, and shows the forecast and active National Weather Service winter and wind alerts at each stop at that arrival time. Slide the departure time to compare days without re-fetching anything.

## Run it

```bash
cd routeweather
python3 -m http.server 8000   # then open http://localhost:8000
```

The page uses ES modules, so it must be served over HTTP; opening `index.html` from a file will not work.

## Use it on your phone

The repo includes a workflow (`.github/workflows/route-weather-pages.yml`) that publishes the app to GitHub Pages. One-time setup:

1. Merge this branch into the repository's default branch.
2. In the repo on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Open the **Actions** tab, pick *Deploy Route Weather to GitHub Pages*, and run it (it also runs on every later change to `routeweather/`).
4. The page address is `https://<your-github-name>.github.io/scaling-giggle/`. Open it on your phone and use Share → Add to Home Screen.

No account other than GitHub is needed, and nothing here uses a key. The site is public, so anyone with the link can open it.

## What is estimated

- **Arrival times** come from OpenStreetMap routing (OSRM), which estimates speed from road type, not posted limits. Expect a few minutes of error on a long highway drive.
- **Forecast confidence** is shown per stop: *firm* (within 3 days), *likely* (4 to 7 days), *rough* (8 to 16 days), or *unavailable* (past 16 days or already past).
- Departure time is read in your device's time zone; each stop's arrival is shown in that stop's own local time.

## Tests

```bash
node --test 'routeweather/test/*.test.js'   # unit tests
node routeweather/test/ui.smoke.mjs         # browser smoke test (needs Playwright)
```

## Adding road conditions later

Road closures, chain requirements and pass reports come from state feeds that need free API keys and cannot be called safely from a web page:

- Idaho 511
- Oregon TripCheck
- Washington WSDOT
- Utah UDOT Traffic

The plan is a small Cloudflare Worker that holds the four keys and, given the stop coordinates (`POST {"stops":[{"lat":..,"lon":..}]}`), returns `{"events":[{"state":"OR","stopIndex":1,"kind":"chains","text":"..."}]}`. Once it exists, put its URL in `config.js` (`WORKER_URL`) and a "Road conditions" status and the events appear on the matching stops. While `WORKER_URL` is empty, the road section stays hidden.
