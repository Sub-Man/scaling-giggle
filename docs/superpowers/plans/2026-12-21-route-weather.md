# Route Weather Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A phone-friendly planning page that routes start→end, estimates arrival time at stops along the way, and shows the forecast (up to 16 days out) and NWS alerts at each stop at its arrival time.

**Architecture:** Static page `routeweather/index.html` loading small ES modules from `routeweather/lib/`. Pure logic (stop sampling, hour picking, warning flags, alert filtering, response parsing) is unit-tested with Node's built-in runner; network calls take an injectable `fetchFn`. The page calls OSRM, Nominatim, Open-Meteo and api.weather.gov directly from the browser. Road conditions are an optional later add-on: a `WORKER_URL` config hook only, no Worker built now.

**Tech Stack:** Vanilla JS ES modules, `node:test` (Node ≥ 18), Playwright (pre-installed) for one UI smoke test. No build step, no dependencies.

**Spec:** `docs/superpowers/specs/2026-12-21-route-weather-design.md` (including "Approved amendments")

## Global Constraints

- Free, no keys, no accounts: OSRM (`https://router.project-osrm.org`), Nominatim, Open-Meteo, api.weather.gov.
- Forecast 16 days; confidence labels: firm ≤3 days, likely 4–7 days, rough 8+ days.
- Units: °F, mph, miles, 12-hour clock, each stop's own local time zone.
- Stops: roughly every 45–60 min of driving, always including start and end, max 12.
- Arrival times are labelled "estimated" (OSRM uses road-class speeds, not posted limits).
- Each data source (route, weather, alerts, roads) fails independently and shows a status line; the page renders whatever it has.
- Nominatim: ≤1 request/second.
- Phone-first single column, styled like `cancheck/index.html` (same CSS variables, light/dark).
- Road conditions: only the `WORKER_URL` hook; section hidden while unset.

## Review Focus

- Route crossing a time-zone line (Boise→La Grande): each stop's arrival shows in that stop's local clock time, and the right forecast hour is picked.
- Arrival time past the 16-day window, or already in the past: show "forecast unavailable", never a wrong hour.
- Very short route or start≈end: still returns start and end stops, no crash or duplicate stops.
- Any single source failing (OSRM no route, Open-Meteo/NWS error or 429): other sections still render, with a clear status.
- Place search returning nothing, or reverse-geocoding failing for a stop: friendly message / coordinate fallback label, not a blank row.

---

### Task 1: Stop sampling

**Files:**
- Create: `routeweather/lib/stops.js`
- Test: `routeweather/test/stops.test.js`

**Interfaces:**
- Produces: `Route = { coords: [lon:number, lat:number][], cumSeconds: number[], cumMeters: number[] }` (parallel arrays; `cumSeconds[0] = 0`).
- Produces: `sampleStops(route: Route, departureMs: number, spacingSeconds = 3000, maxStops = 12): Stop[]` where `Stop = { lat, lon, secondsFromStart, arrivalMs, milesFromStart }`.

- [ ] **Step 1: Write failing tests** in `stops.test.js`: (a) 3-hour straight route, spacing 3000 s → first stop `secondsFromStart 0`, last equals total, intermediate stops ≈ every 3000 s, `arrivalMs = departureMs + secondsFromStart*1000`, positions interpolated between `coords`; (b) 20-hour route → length ≤ 12 with start and end present; (c) 10-minute route and a zero-length route (all coords equal) → exactly start and end (or one stop if identical), no `NaN`.
- [ ] **Step 2:** Run `node --test routeweather/test/` — expect FAIL (module missing).
- [ ] **Step 3: Implement `sampleStops`** — walk `cumSeconds`, linearly interpolating lat/lon between bracketing coords; if the count at the given spacing exceeds `maxStops`, widen spacing to `total/(maxStops-1)`; convert `cumMeters` to miles.
- [ ] **Step 4:** Run tests — expect PASS.
- [ ] **Step 5: Commit** `git add routeweather && git commit -m "Add route stop sampling"`

### Task 2: Weather logic

**Files:**
- Create: `routeweather/lib/weather.js`
- Test: `routeweather/test/weather.test.js`, `routeweather/test/fixtures/openmeteo.json` (trimmed real-shaped response: `hourly.time` local ISO strings, `utc_offset_seconds`, arrays for the variables below)

**Interfaces:**
- Produces: `confidenceLabel(arrivalMs, nowMs): 'firm'|'likely'|'rough'|'unavailable'` (≤3 d firm, ≤7 d likely, ≤16 d rough; >16 d or more than 1 h in the past → `unavailable`).
- Produces: `weatherUrl(lat, lon): string` — `https://api.open-meteo.com/v1/forecast` with `hourly=temperature_2m,precipitation_probability,snowfall,weather_code,wind_speed_10m,wind_gusts_10m`, `temperature_unit=fahrenheit`, `wind_speed_unit=mph`, `precipitation_unit=inch`, `forecast_days=16`, `timezone=auto`.
- Produces: `pickHour(forecast, arrivalMs): Reading|null`, `Reading = { localTime: string, tempF, precipProb, snowIn, windMph, gustMph, code, summary }`. Converts `arrivalMs` to the stop's local time using `utc_offset_seconds`, then takes the nearest hour; `null` if outside the returned range.
- Produces: `warningFlags(reading): { level: 0|1|2, reasons: string[] }` — level 1: snow codes (71–77, 85, 86) or `snowIn>0` or gust ≥30 mph or (temp ≤32 °F and precipProb ≥40); level 2: freezing rain codes (56, 57, 66, 67) or `snowIn ≥ 0.2` or gust ≥45.
- Produces: `fetchStopWeather(stop, fetchFn = fetch): Promise<Forecast>` (throws on non-OK).

- [ ] **Step 1: Write failing tests:** `confidenceLabel` at 2, 5, 10, 17 days and −2 h; `pickHour` with the fixture for an arrival that is e.g. 40 min past an hour in a non-UTC zone (assert the specific `tempF` and `localTime`) and for an arrival beyond the array (null); `warningFlags` for each level/threshold boundary (gust 29→0, 30→1, 45→2; code 66→2; clear→0).
- [ ] **Step 2:** Run — expect FAIL.
- [ ] **Step 3: Implement** the four pure functions plus `fetchStopWeather`; `summary` maps WMO code to short text ("Light snow", "Clear", …).
- [ ] **Step 4:** Run — expect PASS.
- [ ] **Step 5: Commit** `git commit -am "Add weather logic"` (after `git add routeweather`).

### Task 3: NWS alerts

**Files:**
- Create: `routeweather/lib/alerts.js`
- Test: `routeweather/test/alerts.test.js`, `routeweather/test/fixtures/nws-alerts.json`

**Interfaces:**
- Produces: `alertsUrl(lat, lon): string` → `https://api.weather.gov/alerts/active?point=<lat>,<lon>`.
- Produces: `alertsActiveAt(geojson, arrivalMs): Alert[]`, `Alert = { event, headline, severity }`; keeps only road-relevant events (event name matches `/winter|ice|snow|blizzard|freez|wind|avalanche/i`) whose window (`onset ?? effective` to `ends ?? expires`) contains `arrivalMs`.
- Produces: `fetchAlerts(stop, fetchFn = fetch): Promise<GeoJSON>`; non-US or HTTP 404/400 resolves to an empty feature collection rather than throwing.

- [ ] **Step 1: Write failing tests:** fixture with a Winter Storm Warning (onset tomorrow, ends day after), a Flood Watch, and an expired alert; assert arrival inside the window returns only the winter storm, arrival before onset returns none, and 404 handling returns empty.
- [ ] **Step 2:** Run — expect FAIL. **Step 3:** Implement. **Step 4:** Run — expect PASS.
- [ ] **Step 5: Commit** `git add routeweather && git commit -m "Add NWS alert filtering"`

### Task 4: Routing and place lookup

**Files:**
- Create: `routeweather/lib/route.js`
- Test: `routeweather/test/route.test.js`, `routeweather/test/fixtures/osrm.json`, `routeweather/test/fixtures/nominatim-*.json`

**Interfaces:**
- Consumes: `Route` type from Task 1.
- Produces: `Place = { name, lat, lon }`; `geocode(query, fetchFn = fetch): Promise<Place[]>` (max 5, US-biased not required); `osrmUrl(from: Place, to: Place): string` (`/route/v1/driving/<lon,lat;lon,lat>?overview=full&geometries=geojson&steps=true`); `parseOsrm(json): Route` — builds coords from step geometries and spreads each step's duration/distance linearly along its coordinates; throws `RouteError('No route found')` when `code !== 'Ok'`; `fetchRoute(from, to, fetchFn = fetch): Promise<Route>`; `nameStop(lat, lon, fetchFn = fetch): Promise<string>` — Nominatim reverse, prefers city/town/village/hamlet + state abbreviation; on any failure returns `` `${lat.toFixed(2)}, ${lon.toFixed(2)}` ``.
- Internal: a throttle so successive Nominatim calls are ≥1100 ms apart (injectable `sleep` for tests).

- [ ] **Step 1: Write failing tests:** `parseOsrm` on the fixture gives monotonically increasing `cumSeconds`/`cumMeters` and a final value equal to the fixture's `routes[0].duration`; `NoRoute` response throws `RouteError`; `geocode` with empty array returns `[]`; `nameStop` returns town name from fixture and coordinate fallback on a rejecting `fetchFn`; throttle test with fake `sleep` asserts the second call waits.
- [ ] **Step 2:** Run — expect FAIL. **Step 3:** Implement. **Step 4:** Run — expect PASS.
- [ ] **Step 5: Commit** `git add routeweather && git commit -m "Add OSRM routing and Nominatim lookup"`

### Task 5: Optional road-conditions hook

**Files:**
- Create: `routeweather/lib/roads.js`, `routeweather/config.js` (`export const WORKER_URL = '';`)
- Test: `routeweather/test/roads.test.js`

**Interfaces:**
- Produces: `fetchRoadEvents(workerUrl: string, stops: Stop[], fetchFn = fetch): Promise<{ status: 'not-configured'|'ok'|'unavailable', events: RoadEvent[] }>`, `RoadEvent = { state: 'ID'|'OR'|'WA'|'UT', stopIndex: number, kind: 'closure'|'chains'|'incident'|'pass'|'other', text: string }`. Empty `workerUrl` → `not-configured` with no network call; fetch failure → `unavailable`; otherwise POSTs `{ stops: [{lat,lon}] }` and returns the Worker's `{ events }`.

- [ ] **Step 1: Write failing tests** for the three statuses (assert `fetchFn` is not called when unconfigured). **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Commit** `git add routeweather && git commit -m "Add optional road conditions hook"`

### Task 6: Page — plan a trip end to end

**Files:**
- Create: `routeweather/index.html` (inline CSS copied from the Can Check variables; `<script type="module">` importing `./lib/*.js` and `./config.js`)
- Test: `routeweather/test/ui.smoke.mjs` (Playwright; serves `routeweather/` via `python3 -m http.server`, intercepts all external hosts with the fixtures, asserts results)

**Interfaces:**
- Consumes: everything from Tasks 1–5.
- Produces: DOM contract for tests — `#from`, `#to`, `#depart` (`datetime-local`), `#go` button, `#results` containing one `.stop` per stop with children `.time`, `.place`, `.temp`, `.summary`, `.conf`, `.flag`, and a `.status` line per source (`data-source="route|weather|alerts|roads"`).

- [ ] **Step 1: Write the smoke test:** type "Boise" and "Spokane" (mocked Nominatim results, pick the first suggestion), set a departure, click `#go`; expect ≥2 `.stop` rows with arrival times in order, a `.conf` label on each, a flagged row for a mocked Winter Storm Warning and snow hour, and `[data-source=roads]` absent/hidden while `WORKER_URL` is empty.
- [ ] **Step 2:** Run `node routeweather/test/ui.smoke.mjs` — expect FAIL.
- [ ] **Step 3: Build the page:** debounced place autocomplete (suggestions list under each input); on `#go` fetch route → sample stops → name stops sequentially (progress text "Naming stops…") → weather and alerts for all stops in parallel with `Promise.allSettled`; render rows with local arrival time via `Intl.DateTimeFormat` using the forecast's `timezone`; confidence chip colors reuse `--keep/--soon/--toss`; header shows total drive time/miles labelled "estimated".
- [ ] **Step 4:** Run smoke test — expect PASS. Take one phone-width screenshot to check the layout by eye.
- [ ] **Step 5: Commit** `git add routeweather && git commit -m "Add route weather page"`

### Task 7: Departure shifting, memory, failure states

**Files:**
- Modify: `routeweather/index.html`
- Test: `routeweather/test/ui.smoke.mjs` (add cases)

**Interfaces:**
- Consumes: the Task 6 DOM contract. Produces: `#shift` range input (−12 to +72 hours in 1-hour steps, relative to chosen departure) and `localStorage` key `routeweather:last` = `{ from, to, depart }`.

- [ ] **Step 1: Add failing smoke cases:** (a) moving `#shift` changes row times and conf labels but triggers **no** new Open-Meteo/OSRM requests (count intercepted calls); (b) reload restores last from/to; (c) Open-Meteo returning 429 → rows still show times and places, weather cells say "forecast unavailable", `[data-source=weather]` shows the error; (d) OSRM `NoRoute` → clear "No driving route found" message; (e) departure 20 days out → "forecast unavailable" on all stops; (f) empty geocode result → "No matches" under the input.
- [ ] **Step 2:** Run — expect FAIL. **Step 3:** Implement: cache route/weather/alerts per stop after the first plan and re-render with shifted `arrivalMs`; add the status lines and messages; add a one-line "Forecasts past ~7 days are rough" note.
- [ ] **Step 4:** Run smoke tests and `node --test routeweather/test/` — expect all PASS.
- [ ] **Step 5: Commit** `git add routeweather && git commit -m "Add departure shift, trip memory, failure states"`

### Task 8: Usage notes

**Files:**
- Create: `routeweather/README.md`

- [ ] **Step 1:** Write the README: how to run locally (`python3 -m http.server` in `routeweather/`; modules do not load from `file://`), how to put it on a phone (GitHub Pages from this repo), what's estimated vs exact, and a short section "Adding road conditions later" naming the four feeds (Idaho 511, Oregon TripCheck, WSDOT, UDOT Traffic), that each needs a free key held in a Cloudflare Worker, and that setting `WORKER_URL` in `config.js` turns the section on.
- [ ] **Step 2: Commit and push** `git add routeweather && git commit -m "Add route weather README" && git push -u origin claude/sharp-cray-qnghf7`

---

## Self-review notes
- Spec coverage: routing (T4), stops/arrival (T1), 16-day weather + confidence + flags (T2), NWS alerts (amendment, T3), optional roads (T5), departure shift/last trip/per-source status (T7), phone styling (T6), README/hosting (T8). Worker itself is deliberately out of scope per the amendment.
- Names checked across tasks: `Route`, `Stop`, `Place`, `Reading`, `fetchStopWeather`, `fetchAlerts`, `fetchRoadEvents` are used identically throughout.
- Builder's calls left open: exact stop-name snapping to towns (T4/T6 may dedupe consecutive identical names), WMO code text, styling details.
