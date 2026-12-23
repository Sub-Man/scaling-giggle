# Route Weather Planner — Design

Date: 2026-12-21 · Status: awaiting approval

## Intent and why
A trip *planner* (not a navigator). The user enters a start, an end and a
departure date/time. The app finds the driving route, estimates when they will
reach each point along it, and shows the forecast and road conditions for each
point **at that arrival time**. Motivation: the free tier of the Drive Weather
app only looks ~36 hours ahead; the user wants 7+ days so they can pick a
departure day/time before leaving. Used a few times per winter, on a phone,
beforehand only.

Example: Boise ID → Spokane WA leaving 8:00 AM shows Ontario OR at 9:00,
La Grande OR at 10:30, and so on.

## Goals
- Route from any start to any end, no account needed.
- Per-stop arrival time, temperature, conditions, wind, precipitation chance.
- Forecast reaches 16 days out; each stop labelled by confidence
  (firm ≤3 days, likely 4–7, rough 8+).
- Road conditions (closures, chain/traction requirements, pass reports,
  incidents) near the route for ID, OR, WA, UT.
- Changing departure time/day re-times everything without re-routing.
- Phone-first single page, matching the existing Can Check app's style.

## Non-goals
- Live navigation, GPS tracking or use while driving.
- States other than ID, OR, WA, UT (road data only; weather works anywhere).
- Truck/RV-specific routing, tolls, gas, lodging.
- Accounts, saved trips (v1 may remember the last trip in localStorage).

## Anti-goals (failure even if it "works")
- Showing a precise-looking forecast 12 days out with no caveat.
- Road data silently missing or stale: every state must show its status
  (ok / unavailable / stale with timestamp).
- A leaked API key, or a bill.

## Constraints
- Free to run; no credit card. Routing is free OSRM (public server, light
  personal use). Weather is Open-Meteo (free, no key, 16-day hourly).
  Place search is Nominatim (free, ~1 request/second, needs a valid referer).
- OSRM times come from road-class speeds, not true posted limits; expect
  minutes of error on a long highway drive. The UI says "estimated".
- State feeds (Idaho 511, Oregon TripCheck, WSDOT, UDOT Traffic) need free
  keys and are not reliably callable from a browser, so keys live server-side.
- Existing repo has one file per app (`cancheck/index.html`); follow that.

## Approaches considered
1. **Static page only** — simplest, but no road conditions (keys/CORS). Rejected.
2. **Static page + small Cloudflare Worker (chosen)** — page does routing,
   weather and place search directly; Worker holds the four keys and returns
   only road events near the route. Free tier is ample.
3. **Google Maps APIs** — better speed-limit accuracy; needs a billing
   account and still needs the Worker for roads. Rejected by the user in
   favour of free OSRM.

## Design
**Files:** `routeweather/index.html` (the app) and `routeweather/worker/`
(Cloudflare Worker + README with key setup).

**Flow:**
1. User types start/end; Nominatim autocomplete picks coordinates.
2. OSRM returns route geometry plus per-leg durations.
3. App samples the route into stops: roughly every 45–60 min of driving and at
   named towns, always including start and end (cap ~12 stops).
4. Each stop's arrival time = departure + cumulative duration (estimated).
5. One Open-Meteo call per stop for hourly data; pick the hour nearest arrival.
6. The Worker is called once with the route's bounding corridor; it returns
   road events per state, filtered to ≤ ~5 mi from the route and attached to
   the nearest stop.
7. Render the list (see sketch in conversation); warn flags for snow/ice,
   freezing rain, wind ≥ 30 mph, closures, chain laws.

**Departure control:** date + time picker and a slider to shift by ±hours;
changing it only recomputes arrival times and re-reads cached weather.

**Errors:** each source fails independently; the page still shows what it has,
with a per-source status line.

**Units:** °F, mph, miles, 12-hour clock, local time zone of each stop.

## Left to the builder
Exact stop-sampling rules, warning thresholds, styling within the Can Check
look, caching, Worker route/response shape, and per-state feed parsing.

## Calls I made (change any)
- °F/mph/12-hour clock; max ~12 stops; Worker on Cloudflare (free).
- Road feeds optional: app works without keys, showing "unavailable".
- Departure slider and last-trip memory are in; saved trip lists are out.
- Confidence cutoffs at 3 and 7 days.

## Approved amendments (2026-12-21)
Status: **approved by the user.**
- The Cloudflare Worker and state road feeds are an **optional later add-on**.
  The first version works with no account: the road section appears only once
  a Worker URL is configured.
- First version adds **NWS alerts** (api.weather.gov, no key, browser-callable)
  per stop for US points: winter storm, ice, blowing snow and high-wind
  warnings active at the arrival time.
- Routing is free OSRM, as chosen.
